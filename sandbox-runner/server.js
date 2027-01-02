import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const PORT = Number.parseInt(process.env.PORT || '8200', 10);
const RUNNER_TOKEN = process.env.SANDBOX_RUNNER_TOKEN || '';
const DOCKER_RUNTIME = process.env.SANDBOX_RUNTIME || 'runc'; // Set to 'runsc' for gVisor
const MAX_CONCURRENT_JOBS = Number.parseInt(process.env.MAX_CONCURRENT_JOBS || '4', 10);
const MAX_BODY_BYTES = 256 * 1024;
const MAX_OUTPUT_BYTES = 5 * 1024 * 1024;

const LANGUAGE_IMAGES = {
  javascript: process.env.SANDBOX_IMAGE_NODE || 'node:22-alpine',
  typescript: process.env.SANDBOX_IMAGE_NODE || 'node:22-alpine',
  python: process.env.SANDBOX_IMAGE_PYTHON || 'python:3.12-alpine',
  c: process.env.SANDBOX_IMAGE_GCC || 'gcc:14',
  cpp: process.env.SANDBOX_IMAGE_GCC || 'gcc:14',
  java: process.env.SANDBOX_IMAGE_JAVA || 'eclipse-temurin:21-jdk-alpine',
  go: process.env.SANDBOX_IMAGE_GO || 'golang:1.23-alpine',
  rust: process.env.SANDBOX_IMAGE_RUST || 'rust:1.83-alpine',
};

const LANGUAGE_CONFIG = {
  javascript: { ext: '.js', cmd: ['node', '/work/main.js'] },
  typescript: { ext: '.ts', cmd: ['node', '--experimental-strip-types', '/work/main.ts'] },
  python: { ext: '.py', cmd: ['python3', '/work/main.py'] },
  c: { ext: '.c', cmd: ['sh', '-c', 'gcc /work/main.c -O2 -o /tmp/a.out && /tmp/a.out'] },
  cpp: { ext: '.cpp', cmd: ['sh', '-c', 'g++ /work/main.cpp -O2 -std=c++17 -o /tmp/a.out && /tmp/a.out'] },
  java: { ext: '.java', cmd: ['sh', '-c', 'javac -d /tmp /work/Main.java && java -cp /tmp Main'] },
  go: { ext: '.go', cmd: ['sh', '-c', 'GOCACHE=/tmp/gocache go run /work/main.go'] },
  rust: { ext: '.rs', cmd: ['sh', '-c', 'rustc /work/main.rs -o /tmp/a.out && /tmp/a.out'] },
};

let activeJobs = 0;

function isAuthorized(req) {
  if (!RUNNER_TOKEN) return false;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return false;
  const provided = Buffer.from(header.slice(7).trim(), 'utf8');
  const expected = Buffer.from(RUNNER_TOKEN, 'utf8');
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function clampMs(value, fallback, min = 500, max = 30_000) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function runDockerJob({ code, language, input, timeoutMs }) {
  return new Promise((resolve) => {
    const started = Date.now();
    const langKey = String(language || '').toLowerCase();
    const config = LANGUAGE_CONFIG[langKey];
    const image = LANGUAGE_IMAGES[langKey];
    if (!config || !image) {
      return resolve({
        success: false,
        output: '',
        error: `Unsupported sandbox language: ${language}`,
        executionTime: 0,
        compileTime: 0,
        runTime: 0,
      });
    }

    const workDir = path.join(os.tmpdir(), `preploop-job-${crypto.randomBytes(12).toString('hex')}`);
    const fileName = langKey === 'java' ? 'Main.java' : `main${config.ext}`;
    const sourcePath = path.join(workDir, fileName);

    fs.mkdir(workDir, { recursive: true, mode: 0o700 })
      .then(() => fs.writeFile(sourcePath, String(code || ''), { encoding: 'utf8', mode: 0o444 }))
      .then(() => {
        const dockerArgs = [
          'run',
          '--rm',
          '-i',
          `--runtime=${DOCKER_RUNTIME}`,
          '--network=none',
          '--read-only',
          '--tmpfs', '/tmp:rw,exec,nosuid,nodev,size=64m',
          '--memory=256m',
          '--memory-swap=256m',
          '--cpus=1',
          '--pids-limit=64',
          '--cap-drop=ALL',
          '--security-opt=no-new-privileges',
          '--user', '65534:65534',
          '-v', `${workDir}:/work:ro`,
          image,
          ...config.cmd,
        ];

        const child = execFile(
          'docker',
          dockerArgs,
          { timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, env: { PATH: process.env.PATH || '' } },
          (err, stdout, stderr) => {
            const elapsed = Date.now() - started;
            fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
            const out = String(stdout || '').trim();
            const errText = String(stderr || '').trim();
            if (err) {
              const timedOut = err.killed || err.signal === 'SIGTERM';
              return resolve({
                success: false,
                output: out,
                error: timedOut
                  ? `Execution timed out after ${timeoutMs}ms`
                  : (errText || err.message || 'Runtime error'),
                executionTime: elapsed,
                compileTime: 0,
                runTime: elapsed,
              });
            }
            resolve({
              success: true,
              output: out || '(No output)',
              executionTime: elapsed,
              compileTime: 0,
              runTime: elapsed,
            });
          },
        );

        if (child.stdin) {
          child.stdin.end(String(input || ''));
        }
      })
      .catch((err) => {
        fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
        resolve({
          success: false,
          output: '',
          error: `Sandbox preparation failed: ${err.message}`,
          executionTime: Date.now() - started,
          compileTime: 0,
          runTime: 0,
        });
      });
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/health') {
    return sendJson(res, 200, {
      ok: true,
      runtime: DOCKER_RUNTIME,
      activeJobs,
      maxConcurrentJobs: MAX_CONCURRENT_JOBS,
    });
  }

  if (req.method !== 'POST' || req.url !== '/execute') {
    return sendJson(res, 404, { error: 'Not found' });
  }

  if (!isAuthorized(req)) {
    return sendJson(res, 401, { error: 'Unauthorized' });
  }

  if (activeJobs >= MAX_CONCURRENT_JOBS) {
    return sendJson(res, 429, { error: 'Sandbox runner is busy. Please retry shortly.' });
  }

  try {
    const body = await readJsonBody(req);
    if (typeof body.code !== 'string' || !body.code.trim()) {
      return sendJson(res, 400, { error: 'code must be a non-empty string' });
    }
    if (typeof body.language !== 'string' || !body.language.trim()) {
      return sendJson(res, 400, { error: 'language must be a non-empty string' });
    }

    activeJobs += 1;
    try {
      const result = await runDockerJob({
        code: body.code,
        language: body.language,
        input: typeof body.input === 'string' ? body.input : '',
        timeoutMs: clampMs(body.timeoutMs, 5000),
      });
      return sendJson(res, 200, result);
    } finally {
      activeJobs -= 1;
    }
  } catch (err) {
    return sendJson(res, err.statusCode || 500, { error: err.message || 'Sandbox error' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[sandbox-runner] Listening on :${PORT} (runtime=${DOCKER_RUNTIME}, maxJobs=${MAX_CONCURRENT_JOBS})`);
});
