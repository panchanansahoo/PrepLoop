import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { SQL_SCHEMAS } from '../data/sqlSchemas.js';

export const SANDBOX_MAX_BUFFER = 5 * 1024 * 1024; // 5MB max output;
export const DEFAULT_EXEC_TIMEOUT_MS = 3000;
export const DEFAULT_COMPILE_TIMEOUT_MS = 5000;
export const MAX_EXEC_TIMEOUT_MS = 30000;

export function clampMaxBuffer(bufferSize) {
    if (typeof bufferSize !== 'number' || Number.isNaN(bufferSize) || bufferSize <= 0) {
        return SANDBOX_MAX_BUFFER;
    }
    return Math.min(bufferSize, SANDBOX_MAX_BUFFER);
}

export function clampTimeout(timeoutMs, defaultMs = DEFAULT_EXEC_TIMEOUT_MS) {
    if (typeof timeoutMs !== 'number' || Number.isNaN(timeoutMs) || timeoutMs <= 0) {
        return defaultMs;
    }
    return Math.min(timeoutMs, MAX_EXEC_TIMEOUT_MS);
}

// SECURITY: Sanitized environment for child processes — only expose PATH
// This prevents user-submitted code from reading secrets like API keys,
// database credentials, or service role keys via process.env
export const SANDBOX_ENV = Object.freeze({
    PATH: process.env.PATH || '',
    HOME: os.tmpdir(),
    TMPDIR: os.tmpdir(),
    NODE_ENV: 'sandbox',
    // Disable Node.js inspector and debugger in sandboxed code
    NODE_OPTIONS: '--no-warnings',
});

/**
 * Asynchronously execute a binary or script using non-blocking child_process.execFile with:
 * - Native Promise wrapper
 * - AbortController cancellation via signal
 * - Safe bounded maxBuffer
 * - Safe timeouts with process cleanup
 * - Proper error handling (stdin EPIPE protection, stderr capture)
 *
 * @param {string} command - Path or binary to execute
 * @param {string[]} args - Command arguments
 * @param {object} [options] - Options
 * @param {string} [options.input] - Stdin input string
 * @param {number} [options.timeout] - Timeout in milliseconds
 * @param {string} [options.cwd] - Working directory
 * @param {object} [options.env] - Environment variables (defaults to SANDBOX_ENV)
 * @param {number} [options.maxBuffer] - Maximum output buffer size
 * @param {AbortSignal} [options.signal] - Optional external AbortSignal
 * @returns {Promise<Buffer>} Resolves with stdout buffer
 */
export function execFileAsync(command, args, {
    input = '',
    timeout = DEFAULT_EXEC_TIMEOUT_MS,
    cwd,
    env = SANDBOX_ENV,
    maxBuffer = SANDBOX_MAX_BUFFER,
    signal = null,
} = {}) {
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            const err = new Error(signal.reason ? String(signal.reason) : 'Execution cancelled: operation was aborted');
            err.name = 'AbortError';
            err.code = 'ABORT_ERR';
            return reject(err);
        }

        const controller = new AbortController();
        const safeTimeout = clampTimeout(timeout, DEFAULT_EXEC_TIMEOUT_MS);
        const safeMaxBuffer = clampMaxBuffer(maxBuffer);

        let timeoutId = null;
        let onExternalAbort = null;
        let settled = false;
        let timedOut = false;

        const cleanup = () => {
            if (timeoutId) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
            if (signal && onExternalAbort && typeof signal.removeEventListener === 'function') {
                signal.removeEventListener('abort', onExternalAbort);
            }
        };

        if (signal && typeof signal.addEventListener === 'function') {
            onExternalAbort = () => {
                controller.abort(signal.reason || new Error('The operation was aborted'));
            };
            signal.addEventListener('abort', onExternalAbort, { once: true });
        }

        timeoutId = setTimeout(() => {
            timedOut = true;
            controller.abort(new Error(`Execution timed out after ${safeTimeout}ms`));
        }, safeTimeout);

        let child;
        try {
            child = execFile(
                command,
                args,
                {
                    timeout: safeTimeout,
                    signal: controller.signal,
                    shell: false,
                    cwd,
                    env,
                    maxBuffer: safeMaxBuffer,
                    encoding: 'buffer',
                },
                (error, stdout, stderr) => {
                    if (settled) return;
                    settled = true;
                    cleanup();

                    if (error) {
                        if (timedOut && (error.name === 'AbortError' || error.code === 'ABORT_ERR')) {
                            error.message = `Execution timed out after ${safeTimeout}ms`;
                        }
                        error.stdout = stdout;
                        error.stderr = stderr;
                        reject(error);
                        return;
                    }
                    resolve(stdout);
                }
            );
        } catch (syncErr) {
            if (settled) return;
            settled = true;
            cleanup();
            reject(syncErr);
            return;
        }

        if (controller.signal && typeof controller.signal.addEventListener === 'function') {
            controller.signal.addEventListener('abort', () => {
                if (child && typeof child.kill === 'function' && !child.killed) {
                    try {
                        child.kill('SIGTERM');
                    } catch { /* ignore kill error */ }
                }
            }, { once: true });
        }

        if (child && typeof child.on === 'function') {
            child.on('error', (streamErr) => {
                if (settled) return;
                settled = true;
                cleanup();
                reject(streamErr);
            });
        }

        if (child?.stdin) {
            child.stdin.on('error', () => { /* ignore EPIPE if child exits before reading stdin */ });
            if (input) {
                child.stdin.write(input);
            }
            child.stdin.end();
        }
    });
}

// SECURITY: Static pattern analysis to detect and reject dangerous system calls,
// process execution, file exfiltration, and socket operations before compilation/execution.
export const DANGEROUS_PATTERNS_BY_LANG = {
    python: [
        /\b(?:import\s+(?:os|subprocess|pty|shlex|shutil|ctypes|socket|urllib|requests|http(?:\.client)?|pathlib|winreg|multiprocessing|asyncio\.subprocess|importlib|builtins|marshal|pickle|fcntl|resource|posix|nt))\b/i,
        /\b(?:from\s+(?:os|subprocess|pty|shlex|shutil|ctypes|socket|urllib|requests|http(?:\.client)?|pathlib|winreg|multiprocessing|importlib|builtins|marshal|pickle|fcntl|resource|posix|nt)\s+import)\b/i,
        /\b__import__\s*\(/i,
        /\b(?:eval|exec)\s*\(/i,
        /\bopen\s*\([^)]*['"][rwa]/i,
        /\bgetattr\s*\(\s*__builtins__/i,
        /\b__builtins__\b/i,
        /\bsys\.modules\b/i,
        /\b__subclasses__\b/i,
        /\bos\.(?:system|popen|spawn|exec|remove|unlink|rmdir|mkdir|rename|chmod|chown)/i,
    ],
    javascript: [
        /\b(?:require\s*\(|import\s*\(|import\s+.*?from\s*)\s*['"](?:node:)?(?:child_process|fs|fs\/promises|net|http|https|tls|dgram|dns|cluster|worker_threads|process|v8|vm|os|inspector)['"]/i,
        /\brequire\s*\(\s*[^'"\s)]/i,
        /\bimport\s*\(/i,
        /\bprocess\s*\.\s*(?:exit|kill|binding|mainModule|abort)\b/i,
        /\b(?:process|globalThis\s*\[\s*['"]process['"]\s*\])\s*\[/i,
        /\bchild_process\b/i,
        /\b(?:eval|Function)\s*\(/i,
    ],
    c: [
        /#\s*include\s*[<"](?:sys\/|unistd\.h|windows\.h|winsock|process\.h|direct\.h|io\.h)/i,
        /\b(?:system|popen|fork|vfork|clone|exec[lvp]*e?|kill|socket|connect|remove|unlink|freopen|fopen)\s*\(/i,
        /\b(?:__asm__|asm)\s*(?:\(|volatile)/i,
        /##\s*(?:system|exec|popen)/i,
    ],
    cpp: [
        /#\s*include\s*[<"](?:sys\/|unistd\.h|windows\.h|winsock|process\.h|direct\.h|io\.h|fstream|filesystem)/i,
        /\bstd::filesystem\b/i,
        /\b(?:system|popen|fork|vfork|clone|exec[lvp]*e?|kill|socket|connect|remove|unlink|freopen|fopen)\s*\(/i,
        /\b(?:__asm__|asm)\s*(?:\(|volatile)/i,
        /##\s*(?:system|exec|popen)/i,
    ],
    java: [
        /\b(?:Runtime\s*\.\s*getRuntime\s*\(\s*\)|ProcessBuilder|System\s*\.\s*(?:exit|load|loadLibrary))/i,
        /\bjava\.(?:lang\.reflect|net|nio\.file)\b/i,
    ],
    go: [
        /"(?:os\/exec|syscall|unsafe|net|net\/http)"/i,
    ],
    rust: [
        /\b(?:std::process|std::net|Command::new|libc::)\b/i,
    ],
};

export function detectDangerousCode(code, language) {
    if (!code || typeof code !== 'string') return null;
    const lang = normalizeLanguage(language);
    const normalized = lang === 'typescript' ? 'javascript' : lang;
    const patterns = DANGEROUS_PATTERNS_BY_LANG[normalized];
    if (!patterns) return null;

    for (const pattern of patterns) {
        if (pattern.test(code)) {
            return `Security violation: forbidden system call or module detected in submission.`;
        }
    }
    return null;
}

export const COMPILED_CACHE_TTL_MS = 5 * 60 * 1000;
export const COMPILED_CACHE_MAX_ENTRIES = 50;
export const COMPILED_BINARY_CACHE = new Map();
export const COMPILED_CACHE_DIR = path.join(os.tmpdir(), 'preploop_compiled_cache');
try {
    if (!fs.existsSync(COMPILED_CACHE_DIR)) {
        fs.mkdirSync(COMPILED_CACHE_DIR, { recursive: true });
    }
} catch { }

export const createCompiledCacheKey = (language, code) => {
    const hash = crypto.createHash('sha256').update(`${language}\n${code}`).digest('hex').slice(0, 32);
    return hash;
};

export const isCacheableCompiledLanguage = (language) => language === 'c' || language === 'cpp';

export const sweepCompiledCache = (force = false) => {
    const now = Date.now();
    for (const [key, entry] of COMPILED_BINARY_CACHE.entries()) {
        const expired = force || (now - entry.createdAt > COMPILED_CACHE_TTL_MS);
        const missing = !fs.existsSync(entry.binaryPath);
        if (expired || missing) {
            if (fs.existsSync(entry.binaryPath)) {
                try { fs.unlinkSync(entry.binaryPath); } catch { }
            }
            COMPILED_BINARY_CACHE.delete(key);
        }
    }

    if (COMPILED_BINARY_CACHE.size <= COMPILED_CACHE_MAX_ENTRIES) return;

    const ordered = [...COMPILED_BINARY_CACHE.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
    const toDelete = ordered.slice(0, COMPILED_BINARY_CACHE.size - COMPILED_CACHE_MAX_ENTRIES);
    for (const [key, entry] of toDelete) {
        if (fs.existsSync(entry.binaryPath)) {
            try { fs.unlinkSync(entry.binaryPath); } catch { }
        }
        COMPILED_BINARY_CACHE.delete(key);
    }
};

const createTempWorkspace = () => fs.mkdtempSync(path.join(os.tmpdir(), 'preploop-exec-'));

const removeTempWorkspace = (workspacePath) => {
    try { fs.rmSync(workspacePath, { recursive: true, force: true }); } catch { }
};

const dedentPythonCode = (code) => {
    const lines = String(code || '').replace(/\r\n/g, '\n').split('\n');
    const nonEmptyLines = lines.filter((line) => line.trim().length > 0);
    if (nonEmptyLines.length === 0) {
        return '';
    }

    const commonIndent = nonEmptyLines.reduce((min, line) => {
        const match = line.match(/^[ \t]*/)?.[0] || '';
        return Math.min(min, match.length);
    }, Number.POSITIVE_INFINITY);

    return lines
        .map((line) => {
            if (!line.trim()) return '';
            const leading = line.match(/^[ \t]*/)?.[0] || '';
            return line.slice(Math.min(commonIndent, leading.length)).replace(/[ \t]+$/g, '');
        })
        .join('\n')
        .replace(/^\n+|\n+$/g, '');
};

const LANGUAGE_ALIASES = {
    c: 'c',
    py: 'python',
    python3: 'python',
    js: 'javascript',
    node: 'javascript',
    ts: 'typescript',
    cxx: 'cpp',
    'c++': 'cpp',
    golang: 'go',
    rs: 'rust',
    sqlite: 'sql',
    postgres: 'sql',
    postgresql: 'sql',
};

const normalizeLanguage = (language = '') => {
    const normalized = String(language || '').toLowerCase().trim();
    return LANGUAGE_ALIASES[normalized] || normalized;
};

const JAVA_CLASS_NAME_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const LANG_CONFIG = {
    python: {
        ext: '.py',
        commands: ['python3', 'python', 'py'],
        run: (file, cmd) => ({ command: cmd, args: [file] }),
    },
    javascript: {
        ext: '.js',
        commands: ['node'],
        run: (file, cmd) => ({ command: cmd, args: [file] }),
    },
    c: {
        ext: '.c',
        commands: ['gcc', 'clang', 'C:\\Program Files\\LLVM\\bin\\clang.exe'],
        compile: (file, out, cmd) => ({ command: cmd, args: ['-o', out, file] }),
        run: (file, cmd, out) => ({ command: out, args: [] }),
    },
    cpp: {
        ext: '.cpp',
        commands: ['g++', 'clang++', 'C:\\Program Files\\LLVM\\bin\\clang++.exe'],
        compile: (file, out, cmd) => ({ command: cmd, args: ['-o', out, file] }),
        run: (file, cmd, out) => ({ command: out, args: [] }),
    },
    java: {
        ext: '.java',
        commands: ['javac'],
        preprocess: (code) => {
            const match = code.match(/public\s+class\s+([^\s{]+)/);
            if (!match) return 'Main';
            const candidate = match[1].replace(/;.*$/, '').trim();
            return candidate && JAVA_CLASS_NAME_PATTERN.test(candidate) ? candidate : 'Main';
        },
        compile: (file, out, cmd, _className) => ({ command: cmd, args: [file] }),
        run: (file, cmd, out, className) => {
            const dir = path.dirname(file);
            return {
                command: 'java',
                args: ['-cp', dir, className],
            };
        },
    },
    go: {
        ext: '.go',
        commands: ['go'],
        run: (file, cmd) => ({ command: cmd, args: ['run', file] }),
    },
    rust: {
        ext: '.rs',
        commands: ['rustc'],
        compile: (file, out, cmd) => ({ command: cmd, args: ['-o', out, file] }),
        run: (file, cmd, out) => ({ command: out, args: [] }),
    },
    sql: {
        ext: '.sql',
        commands: ['sqlite3'],
        run: (file, cmd) => ({ command: cmd, args: [':memory:', '-init', file, ''] }),
    },
};

/**
 * Generate CREATE TABLE and INSERT INTO DDL/DML SQL statements for a schema
 */
export function generateSchemaSql(schema) {
    if (!schema || !Array.isArray(schema.tables)) return '';
    const statements = [];
    for (const table of schema.tables) {
        if (!table || !table.name || !Array.isArray(table.columns)) continue;
        const colDefs = table.columns.map((c) => {
            const type = (c.type || 'TEXT').replace(/ENUM\(.*?\)/i, 'TEXT');
            const parts = [`"${c.name}" ${type}`];
            if (c.primaryKey) parts.push('PRIMARY KEY');
            return parts.join(' ');
        }).join(', ');
        statements.push(`CREATE TABLE IF NOT EXISTS "${table.name}" (${colDefs});`);
        if (Array.isArray(table.sampleData) && table.sampleData.length > 0) {
            const colNames = table.columns.map((c) => `"${c.name}"`).join(', ');
            for (const row of table.sampleData) {
                const vals = row.map((v) => {
                    if (v === null || v === undefined) return 'NULL';
                    if (typeof v === 'number') return v;
                    return "'" + String(v).replace(/'/g, "''") + "'";
                }).join(', ');
                statements.push(`INSERT OR IGNORE INTO "${table.name}" (${colNames}) VALUES (${vals});`);
            }
        }
    }
    return statements.join('\n');
}

/**
 * Identify relevant schemas for a given SQL query
 */
export function getRelevantSchemasForQuery(query = '', explicitSchemaId = null) {
    if (explicitSchemaId && Array.isArray(SQL_SCHEMAS)) {
        const found = SQL_SCHEMAS.find((s) => s.id === explicitSchemaId);
        if (found) return [found];
    }
    const queryLower = String(query || '').toLowerCase();
    const matchedSchemas = new Set();
    if (Array.isArray(SQL_SCHEMAS)) {
        for (const schema of SQL_SCHEMAS) {
            if (!schema || !Array.isArray(schema.tables)) continue;
            for (const table of schema.tables) {
                const regex = new RegExp(`\\b${table.name}\\b`, 'i');
                if (regex.test(queryLower)) {
                    matchedSchemas.add(schema);
                    break;
                }
            }
        }
    }
    if (matchedSchemas.size > 0) {
        return Array.from(matchedSchemas);
    }
    const defaultSchema = Array.isArray(SQL_SCHEMAS)
        ? (SQL_SCHEMAS.find((s) => s.id === 'ecommerce') || SQL_SCHEMAS[0])
        : null;
    return defaultSchema ? [defaultSchema] : [];
}

/**
 * Format columns and rows into a tabular ASCII box string
 */
export function formatTabularOutput(columns, rows) {
    if (!Array.isArray(columns) || columns.length === 0) {
        return '(No columns returned)';
    }
    const colWidths = columns.map((col, idx) => {
        let max = String(col).length;
        if (Array.isArray(rows)) {
            for (const row of rows) {
                const val = row[idx] === null || row[idx] === undefined ? 'NULL' : String(row[idx]);
                if (val.length > max) max = val.length;
            }
        }
        return Math.max(max, 1);
    });

    const sep = '+' + colWidths.map((w) => '-'.repeat(w + 2)).join('+') + '+';
    const header = '| ' + columns.map((col, idx) => String(col).padEnd(colWidths[idx])).join(' | ') + ' |';
    const dataLines = (Array.isArray(rows) ? rows : []).map((row) => {
        return '| ' + row.map((val, idx) => {
            const str = val === null || val === undefined ? 'NULL' : String(val);
            return str.padEnd(colWidths[idx]);
        }).join(' | ') + ' |';
    });

    const parts = [sep, header, sep];
    if (dataLines.length > 0) {
        parts.push(...dataLines);
        parts.push(sep);
        parts.push(`(${rows.length} ${rows.length === 1 ? 'row' : 'rows'} in set)`);
    } else {
        parts.push('(0 rows returned)');
    }
    return parts.join('\n');
}

/**
 * Execute SQL in SQLite with pre-populated schema tables and sample data
 */
export async function executeSqlite(code, input = '', options = {}) {
    const startTime = Date.now();

    const opts = typeof input === 'object' && input !== null
        ? { ...input, ...(typeof options === 'object' && options !== null ? options : {}) }
        : (typeof options === 'object' && options !== null ? options : {});

    if (opts.signal?.aborted) {
        const msg = opts.signal.reason ? String(opts.signal.reason) : 'Execution cancelled: operation was aborted';
        return {
            success: false,
            output: '',
            error: msg,
            columns: ['Error'],
            rows: [[msg]],
            executionTime: 0,
            compileTime: 0,
            runTime: 0,
        };
    }

    if (typeof code !== 'string') {
        return {
            success: false,
            output: '',
            error: 'Code must be a string',
            columns: ['Error'],
            rows: [['Code must be a string']],
            executionTime: 0,
            compileTime: 0,
            runTime: 0,
        };
    }

    if (!code.trim()) {
        return {
            success: false,
            output: '',
            error: 'SQL code is required',
            columns: ['Error'],
            rows: [['SQL code is required']],
            executionTime: 0,
            compileTime: 0,
            runTime: 0,
        };
    }

    let explicitSchemaId = null;
    if (typeof input === 'object' && input !== null) {
        explicitSchemaId = input.schemaId || input.schema;
    } else if (typeof input === 'string' && input.trim()) {
        try {
            const parsed = JSON.parse(input);
            explicitSchemaId = parsed.schemaId || parsed.schema;
        } catch {
            if (/^[a-z0-9_-]+$/i.test(input.trim())) {
                explicitSchemaId = input.trim();
            }
        }
    }

    const ddlDml = getRelevantSchemasForQuery(code, explicitSchemaId)
        .map((s) => generateSchemaSql(s))
        .filter(Boolean)
        .join('\n');

    // Reject dangerous SQLite operations upfront before spawning
    if (/\b(?:ATTACH|DETACH)\s+(?:DATABASE\s+)?/i.test(code) || /\bload_extension\s*\(/i.test(code)) {
        const msg = 'Security violation: ATTACH, DETACH, and load_extension are prohibited in SQL sandbox.';
        return {
            success: false,
            output: '',
            error: msg,
            columns: ['Error'],
            rows: [[msg]],
            executionTime: Date.now() - startTime,
            compileTime: 0,
            runTime: 0,
        };
    }

    // 1. Run node:sqlite inside an isolated child process with timeout, maxBuffer, and authorizer
    const nodeSqliteRunner = `
import fs from 'node:fs';
import { createRequire } from 'node:module';
const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
let sqliteModule;
try {
  sqliteModule = await import('node:sqlite');
} catch {
  process.stdout.write(JSON.stringify({ fallback: true }));
  process.exit(0);
}
if (!sqliteModule?.DatabaseSync) {
  process.stdout.write(JSON.stringify({ fallback: true }));
  process.exit(0);
}
const { DatabaseSync, constants } = sqliteModule;
const db = new DatabaseSync(':memory:');
try {
  if (typeof db.enableLoadExtension === 'function') db.enableLoadExtension(false);
  if (typeof db.enableDefensive === 'function') db.enableDefensive(true);
  if (payload.ddlDml) {
    db.exec(payload.ddlDml);
  }
  if (typeof db.setAuthorizer === 'function' && constants) {
    db.setAuthorizer((action, arg1, arg2) => {
      if (
        action === constants.SQLITE_ATTACH ||
        action === constants.SQLITE_DETACH ||
        action === constants.SQLITE_PRAGMA
      ) {
        return constants.SQLITE_DENY;
      }
      if (
        action === constants.SQLITE_FUNCTION &&
        (String(arg1 || '').toLowerCase() === 'load_extension' || String(arg2 || '').toLowerCase() === 'load_extension')
      ) {
        return constants.SQLITE_DENY;
      }
      return constants.SQLITE_OK;
    });
  }
  const cleaned = String(payload.code || '')
    .replace(/\\/\\*[\\s\\S]*?\\*\\//g, '')
    .split('\\n')
    .map((line) => line.replace(/--.*$/, '').trim())
    .filter(Boolean)
    .join(' ');
  const rawStatements = cleaned.split(';').map((s) => s.trim()).filter(Boolean);
  if (rawStatements.length === 0) {
    process.stdout.write(JSON.stringify({ empty: true }));
    process.exit(0);
  }
  for (let i = 0; i < rawStatements.length - 1; i++) {
    db.exec(rawStatements[i] + ';');
  }
  const lastStmt = rawStatements[rawStatements.length - 1];
  const isQuery = /^\\s*(SELECT|WITH|EXPLAIN|VALUES)\\b/i.test(lastStmt);
  let columns = [];
  let rows = [];
  if (isQuery) {
    const stmt = db.prepare(lastStmt);
    const rowsObj = stmt.all();
    if (rowsObj.length > 0) {
      columns = Object.keys(rowsObj[0]);
      rows = rowsObj.map((r) => columns.map((c) => r[c]));
    } else {
      try {
        if (typeof stmt.columns === 'function') {
          columns = stmt.columns().map((c) => c.name);
        }
      } catch {}
      if (columns.length === 0) columns = ['Result'];
      rows = [];
    }
  } else {
    const stmt = db.prepare(lastStmt);
    const info = stmt.run();
    columns = ['Status', 'Changes'];
    rows = [['Query OK', info?.changes ?? 0]];
  }
  process.stdout.write(JSON.stringify({ success: true, columns, rows }));
} catch (err) {
  process.stdout.write(JSON.stringify({ success: false, error: err?.message || String(err) }));
} finally {
  try { db.close(); } catch {}
}
`;

    try {
        const nodeResult = await execFileAsync(
            'node',
            ['--permission', '--input-type=module', '-e', nodeSqliteRunner],
            {
                input: JSON.stringify({ ddlDml, code }),
                timeout: clampTimeout(opts.timeout, DEFAULT_EXEC_TIMEOUT_MS),
                maxBuffer: clampMaxBuffer(opts.maxBuffer),
                env: SANDBOX_ENV,
                signal: opts.signal || null,
            }
        );
        const parsed = JSON.parse(nodeResult.toString().trim() || '{}');
        if (!parsed.fallback) {
            const duration = Date.now() - startTime;
            if (parsed.empty) {
                return {
                    success: true,
                    output: '(No SQL query to execute)',
                    columns: ['Result'],
                    rows: [['No SQL query to execute']],
                    executionTime: duration,
                    compileTime: 0,
                    runTime: duration,
                };
            }
            if (!parsed.success) {
                const errMsg = parsed.error || 'SQLite execution failed';
                return {
                    success: false,
                    output: '',
                    error: errMsg,
                    columns: ['Error'],
                    rows: [[errMsg]],
                    executionTime: duration,
                    compileTime: 0,
                    runTime: duration,
                };
            }
            const output = formatTabularOutput(parsed.columns, parsed.rows);
            return {
                success: true,
                output,
                columns: parsed.columns,
                rows: parsed.rows,
                executionTime: duration,
                compileTime: 0,
                runTime: duration,
            };
        }
    } catch (err) {
        const duration = Date.now() - startTime;
        const message = err?.stderr ? err.stderr.toString().trim() || err.message : (err?.message || 'SQLite execution failed');
        return {
            success: false,
            output: '',
            error: message,
            columns: ['Error'],
            rows: [[message]],
            executionTime: duration,
            compileTime: 0,
            runTime: duration,
        };
    }

    // 2. Fallback: Python sqlite3 subprocess with authorizer
    try {
        const runnerScript = `import sqlite3, json, sys
con = sqlite3.connect(':memory:')
try:
    cur = con.cursor()
    init_sql = ${JSON.stringify(ddlDml)}
    if init_sql.strip():
        cur.executescript(init_sql)
    def __auth(action, arg1, arg2, db_name, trigger):
        if action in (sqlite3.SQLITE_ATTACH, sqlite3.SQLITE_DETACH, sqlite3.SQLITE_PRAGMA):
            return sqlite3.SQLITE_DENY
        if action == sqlite3.SQLITE_FUNCTION and (str(arg1 or '').lower() == 'load_extension' or str(arg2 or '').lower() == 'load_extension'):
            return sqlite3.SQLITE_DENY
        return sqlite3.SQLITE_OK
    con.set_authorizer(__auth)
    user_code = ${JSON.stringify(code)}
    statements = [s.strip() for s in user_code.split(';') if s.strip()]
    if not statements:
        print(json.dumps({'columns': ['Result'], 'rows': [['No query']], 'output': '(No query)'}))
        sys.exit(0)
    for s in statements[:-1]:
        cur.execute(s)
    cur.execute(statements[-1])
    if cur.description:
        columns = [d[0] for d in cur.description]
        rows = cur.fetchall()
    else:
        columns = ['Status', 'Changes']
        rows = [['Query OK', con.total_changes]]
    print(json.dumps({'columns': columns, 'rows': rows}))
finally:
    con.close()
`;
        const pyResult = await execFileAsync('python', ['-c', runnerScript], {
            timeout: clampTimeout(opts.timeout, DEFAULT_EXEC_TIMEOUT_MS),
            maxBuffer: clampMaxBuffer(opts.maxBuffer),
            env: SANDBOX_ENV,
            signal: opts.signal || null,
        });
        const parsed = JSON.parse(pyResult.toString().trim());
        const output = formatTabularOutput(parsed.columns, parsed.rows);
        const duration = Date.now() - startTime;
        return {
            success: true,
            output,
            columns: parsed.columns,
            rows: parsed.rows,
            executionTime: duration,
            compileTime: 0,
            runTime: duration,
        };
    } catch (fallbackErr) {
        const duration = Date.now() - startTime;
        return {
            success: false,
            output: '',
            error: fallbackErr.message || 'SQLite execution failed',
            columns: ['Error'],
            rows: [[fallbackErr.message || 'SQLite execution failed']],
            executionTime: duration,
            compileTime: 0,
            runTime: duration,
        };
    }
}

/**
 * Execute code in the given language and return the result.
 * @param {string} code - The source code to execute
 * @param {string} language - The programming language (python, javascript, c, cpp, java, go, rust, sql)
 * @param {string|object} [input] - Optional stdin input string or options object
 * @param {object} [options] - Optional execution options (timeout, signal, maxBuffer)
 * @returns {Promise<{ success: boolean, output: string, error?: string, executionTime: number }>}
 */
const ALLOWED_LANGUAGES = new Set(['python', 'javascript', 'c', 'cpp', 'java', 'typescript', 'go', 'rust', 'sql']);

export async function executeCode(code, language, input = '', options = {}) {
    const startTime = Date.now();

    const isInputObj = typeof input === 'object' && input !== null;
    const opts = isInputObj
        ? { ...input, ...(typeof options === 'object' && options !== null ? options : {}) }
        : (typeof options === 'object' && options !== null ? options : {});
    const inputStr = isInputObj
        ? (typeof input.input === 'string' ? input.input : '')
        : (typeof input === 'string' ? input : String(input ?? ''));

    const execTimeout = clampTimeout(opts.timeout, DEFAULT_EXEC_TIMEOUT_MS);
    const compileTimeout = clampTimeout(opts.compileTimeout, DEFAULT_COMPILE_TIMEOUT_MS);
    const execMaxBuffer = clampMaxBuffer(opts.maxBuffer);
    const signal = opts.signal || null;

    if (signal?.aborted) {
        return {
            success: false,
            output: '',
            error: signal.reason ? String(signal.reason) : 'Execution cancelled: operation was aborted',
            executionTime: 0,
            compileTime: 0,
            runTime: 0,
        };
    }

    if (typeof code !== 'string') {
        return {
            success: false, output: '',
            error: 'Code must be a string',
            executionTime: 0, compileTime: 0, runTime: 0,
        };
    }

    if (code.length > 100000) {
        return {
            success: false, output: '',
            error: 'Code is too large. Limit is 100000 characters.',
            executionTime: 0, compileTime: 0, runTime: 0,
        };
    }

    const requestedLanguage = normalizeLanguage(language);
    const isTypeScript = requestedLanguage === 'typescript';
    const normalizedLanguage = isTypeScript ? 'javascript' : requestedLanguage;

    if (!ALLOWED_LANGUAGES.has(normalizedLanguage)) {
        return {
            success: false, output: '',
            error: `Language "${language}" is not supported. Supported: python, javascript, typescript, c, cpp, java, go, rust, sql.`,
            executionTime: 0, compileTime: 0, runTime: 0,
        };
    }

    // SECURITY: Reject forbidden system calls, OS exec, network sockets, or unsafe modules
    const dangerousViolation = detectDangerousCode(code, normalizedLanguage);
    if (dangerousViolation) {
        return {
            success: false,
            output: '',
            error: dangerousViolation,
            executionTime: 0,
            compileTime: 0,
            runTime: 0,
        };
    }

    sweepCompiledCache();

    // SQL / SQLite execution: hydrate schema DDL/DML and execute query
    if (normalizedLanguage === 'sql') {
        return executeSqlite(code, input, opts);
    }

    // JavaScript / TypeScript: execute in sandboxed child process via Node.js
    if (normalizedLanguage === 'javascript') {
        const workspaceDir = createTempWorkspace();
        let tmpFile = path.join(workspaceDir, isTypeScript ? 'playground.ts' : 'playground.js');
        let execCodeText = code;
        if (isTypeScript) {
            try {
                const esbuild = await import('esbuild');
                if (typeof esbuild?.transformSync === 'function') {
                    execCodeText = esbuild.transformSync(code, { loader: 'ts', format: 'esm' }).code;
                    tmpFile = path.join(workspaceDir, 'playground.js');
                }
            } catch {
                // Fall back to Node native TypeScript type-stripping (.ts file)
            }
        }
        try {
            await fs.promises.writeFile(tmpFile, execCodeText, 'utf-8');
            try {
                const result = await execFileAsync('node', [
                    '--permission',
                    `--allow-fs-read=${workspaceDir}`,
                    tmpFile
                ], {
                    timeout: execTimeout,
                    input: inputStr || '',
                    cwd: workspaceDir,
                    env: SANDBOX_ENV,           // SECURITY: sanitized env
                    maxBuffer: execMaxBuffer,
                    signal,
                });
                const output = result.toString().trim() || '(No output — use console.log() to see results)';
                const total = Date.now() - startTime;
                return { success: true, output, executionTime: total, compileTime: 0, runTime: total };
            } catch (runErr) {
                const stderr = runErr.stderr ? runErr.stderr.toString().trim() : '';
                const stdout = runErr.stdout ? runErr.stdout.toString().trim() : '';
                const total = Date.now() - startTime;
                return { success: false, output: stdout, error: stderr || runErr.message || 'Runtime error', executionTime: total, compileTime: 0, runTime: total };
            }
        } catch (fileErr) {
            return { success: false, output: '', error: `Failed to create temp file: ${fileErr.message}`, executionTime: Date.now() - startTime, compileTime: 0, runTime: 0 };
        } finally {
            removeTempWorkspace(workspaceDir);
        }
    }

    // Other languages: execute via child_process
    const langConfig = LANG_CONFIG[normalizedLanguage];
    if (!langConfig) {
        return {
            success: false,
            output: '',
            error: `Language "${language}" is not supported. Supported: python, javascript, typescript, c, cpp, java, go, rust, sql.`,
            executionTime: Date.now() - startTime,
            compileTime: 0,
            runTime: 0,
        };
    }

    // Find available command
    let availableCmd = null;
    for (const cmd of langConfig.commands) {
        try {
            await execFileAsync(cmd, ['--version'], {
                timeout: 3000,
                maxBuffer: execMaxBuffer,
                signal,
            });
            availableCmd = cmd;
            break;
        } catch { /* try next */ }
    }

    if (!availableCmd) {
        return {
            success: false, output: '',
            error: `${normalizedLanguage} runtime not found. Install ${langConfig.commands[0]} or use JavaScript.`,
            executionTime: Date.now() - startTime,
            compileTime: 0,
            runTime: 0,
        };
    }

    const tmpDir = createTempWorkspace();
    let className = 'Main';
    let tmpFile;

    if (normalizedLanguage === 'java') {
        className = langConfig.preprocess(code);
        tmpFile = path.join(tmpDir, `${className}${langConfig.ext}`);
    } else {
        tmpFile = path.join(tmpDir, `playground_${crypto.randomBytes(8).toString('hex')}${langConfig.ext}`);
    }

    try {
        const sourceCode = normalizedLanguage === 'python' ? dedentPythonCode(code) : code;
        await fs.promises.writeFile(tmpFile, sourceCode, 'utf-8');
        const outFile = tmpFile.replace(langConfig.ext, '');
        const compiledOutFile = process.platform === 'win32' && langConfig.compile ? `${outFile}.exe` : outFile;
        let compileTime = 0;
        let finalExecutablePath = compiledOutFile;
        let cacheHit = false;

        // Compile if needed
        if (langConfig.compile) {
            sweepCompiledCache();
            const cacheable = isCacheableCompiledLanguage(normalizedLanguage);
            const cacheKey = cacheable ? createCompiledCacheKey(normalizedLanguage, code) : null;
            const cachedEntry = cacheKey ? COMPILED_BINARY_CACHE.get(cacheKey) : null;

            if (cachedEntry && fs.existsSync(cachedEntry.binaryPath)) {
                finalExecutablePath = cachedEntry.binaryPath;
                cacheHit = true;
            } else {
                const compileStart = Date.now();
                const compileTarget = cacheable
                    ? path.join(COMPILED_CACHE_DIR, `playground_cache_${cacheKey}${process.platform === 'win32' ? '.exe' : ''}`)
                    : compiledOutFile;

                try {
                    const compileExec = langConfig.compile(tmpFile, compileTarget, availableCmd, className);
                    await execFileAsync(compileExec.command, compileExec.args, {
                        timeout: compileTimeout,
                        cwd: tmpDir,
                        env: SANDBOX_ENV,           // SECURITY: sanitized env
                        maxBuffer: execMaxBuffer,
                        signal,
                    });
                    compileTime = Date.now() - compileStart;
                    finalExecutablePath = compileTarget;

                    if (cacheable) {
                        COMPILED_BINARY_CACHE.set(cacheKey, { binaryPath: compileTarget, createdAt: Date.now() });
                    }
                } catch (compileErr) {
                    const stderr = compileErr.stderr ? compileErr.stderr.toString() : compileErr.message;
                    compileTime = Date.now() - compileStart;
                    return { success: false, output: '', error: `Compilation Error:\n${stderr}`, executionTime: Date.now() - startTime, compileTime, runTime: 0, cacheHit };
                }
            }
        }

        // Run
        const executablePath = fs.existsSync(finalExecutablePath)
            ? finalExecutablePath
            : (fs.existsSync(compiledOutFile) ? compiledOutFile : (fs.existsSync(outFile + '.exe') ? outFile + '.exe' : outFile));
        const runExec = langConfig.run(tmpFile, availableCmd, executablePath, className);
        const runStart = Date.now();
        try {
            const result = await execFileAsync(runExec.command, runExec.args, {
                timeout: execTimeout,
                input: inputStr || '',
                cwd: tmpDir,
                env: SANDBOX_ENV,           // SECURITY: sanitized env
                maxBuffer: execMaxBuffer,
                signal,
            });
            const output = result.toString().trim() || '(No output)';
            const runTime = Date.now() - runStart;
            return { success: true, output, executionTime: Date.now() - startTime, compileTime, runTime, cacheHit };
        } catch (runErr) {
            const stderr = runErr.stderr ? runErr.stderr.toString().trim() : '';
            const stdout = runErr.stdout ? runErr.stdout.toString().trim() : '';
            const runTime = Date.now() - runStart;
            return { success: false, output: stdout, error: stderr || runErr.message || 'Runtime error', executionTime: Date.now() - startTime, compileTime, runTime, cacheHit };
        }
    } catch (fileErr) {
        return { success: false, output: '', error: `Failed to create temp file: ${fileErr.message}`, executionTime: Date.now() - startTime, compileTime: 0, runTime: 0 };
    } finally {
        // Cleanup
        try { fs.unlinkSync(tmpFile); } catch { }
        if (langConfig.compile) {
            const cacheable = isCacheableCompiledLanguage(normalizedLanguage);
            const outFile = tmpFile.replace(langConfig.ext, '');
            const compiledOutFile = process.platform === 'win32' ? `${outFile}.exe` : outFile;
            if (!cacheable) {
                try { fs.unlinkSync(compiledOutFile); } catch { }
            }
            try { fs.unlinkSync(outFile); } catch { }
            if (!cacheable) {
                try { fs.unlinkSync(outFile + '.exe'); } catch { }
            }
            if (normalizedLanguage === 'java') {
                try { fs.unlinkSync(path.join(tmpDir, `${className}.class`)); } catch { }
            }
        }
        removeTempWorkspace(tmpDir);
    }
}

export function buildTestWrapper(userCode, language, testCases, fnName, problem_starter_code = '') {
    if (language === 'javascript' || language === 'typescript') {
        const tests = JSON.stringify(testCases);
        return `
${userCode}

// --- Test Runner ---
const __tests = ${tests};
const __results = [];

function __isNumber(v) {
    return typeof v === 'number' && Number.isFinite(v);
}

function __deepEqual(a, b) {
    if (a === b) return true;

    if (__isNumber(a) && __isNumber(b)) {
        return Math.abs(a - b) <= 1e-6;
    }

    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return false;
        for (let i = 0; i < a.length; i++) {
            if (!__deepEqual(a[i], b[i])) return false;
        }
        return true;
    }

    if (a && b && typeof a === 'object' && typeof b === 'object') {
        const aKeys = Object.keys(a).sort();
        const bKeys = Object.keys(b).sort();
        if (!__deepEqual(aKeys, bKeys)) return false;
        for (const k of aKeys) {
            if (!__deepEqual(a[k], b[k])) return false;
        }
        return true;
    }

    return false;
}

function __resolveCallable(targetName) {
    // SECURITY: Use globalThis lookups instead of dynamic evaluation to resolve user-defined functions.
    // Dynamic evaluation allows arbitrary code execution; globalThis[name] only performs property access.

    // 1) Direct function by name via globalThis
    try {
        const direct = globalThis[targetName];
        if (typeof direct === 'function') return direct;
    } catch {}

    // 2) LeetCode-style class Solution with method name
    try {
        const Sol = globalThis['Solution'];
        if (typeof Sol === 'function') {
            const instance = new Sol();

            if (instance && typeof instance[targetName] === 'function') {
                return (...args) => instance[targetName](...args);
            }

            // Fallback to first public method on Solution instance
            const proto = Object.getPrototypeOf(instance) || {};
            const methodNames = Object.getOwnPropertyNames(proto)
                .filter((name) => name !== 'constructor' && typeof instance[name] === 'function');
            if (methodNames.length > 0) {
                return (...args) => instance[methodNames[0]](...args);
            }
        }
    } catch {}

    return null;
}

const __isValidIdentifier = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(${JSON.stringify(fnName)});
const __fn = (() => {
    if (__isValidIdentifier) {
        try {
            if (typeof ${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(fnName) ? fnName : '__missing_fn__'} === 'function') {
                return ${/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(fnName) ? fnName : 'null'};
            }
        } catch {}
    }
    try {
        if (typeof Solution === 'function') {
            const instance = new Solution();
            if (instance && typeof instance[${JSON.stringify(fnName)}] === 'function') {
                return (...args) => instance[${JSON.stringify(fnName)}](...args);
            }
            const proto = Object.getPrototypeOf(instance) || {};
            const methodNames = Object.getOwnPropertyNames(proto)
                .filter((name) => name !== 'constructor' && typeof instance[name] === 'function');
            if (methodNames.length > 0) {
                return (...args) => instance[methodNames[0]](...args);
            }
        }
    } catch {}
    return __resolveCallable(${JSON.stringify(fnName)});
})();

for (const tc of __tests) {
  try {
        if (!__fn) {
            __results.push({ passed: false, expected: tc.output, actual: 'Function ${fnName} not found', input: tc.input, error: 'Function not found' });
            continue;
        }

        const args = Array.isArray(tc.input) ? tc.input : [tc.input];
        const result = __fn(...args);
        const passed = __deepEqual(tc.output, result);
        __results.push({ passed, expected: tc.output, actual: result, input: tc.input });
  } catch (e) {
    __results.push({ passed: false, expected: tc.output, actual: 'Error: ' + e.message, input: tc.input, error: e.message });
  }
}
console.log('__TEST_RESULTS__' + JSON.stringify(__results));
`;
    }

    if (language === 'python') {
        const tests = JSON.stringify(testCases);

        // Detect problem characteristics from starter code and function name
        const starterPy = (problem_starter_code || '').toString();
        const isClassBased = /class\s+(?!Solution)\w+/.test(starterPy) ||
            /def __init__/.test(starterPy) ||
            (testCases.length > 0 && testCases[0]?.input?.[0] === 'class') ||
            (testCases.length > 0 && testCases[0]?.output === 'class');

        // Check if solution code handles conversion internally
        const solHandlesTreeConversion = /(__list_to_tree|list_to_tree)\s*\(/.test(userCode);
        const solHandlesLLConversion = /(__list_to_linked|list_to_linked)\s*\(/.test(userCode);

        // Detect tree functions — only match explicit tree function names, NOT general words like "path"
        const fnLower = fnName.toLowerCase();
        const exactTreeFunctions = [
            'inverttree', 'mergetrees', 'binarytreepaths', 'zigzaglevelorder',
            'levelorder', 'levelorderbottom', 'rightsideview', 'averageoflevels',
            'sumnumbers', 'isvalidbst', 'buildtree', 'lowestcommonancestor',
            'maxdepth', 'mindepth', 'isbalanced', 'issymmetric', 'issubtree',
            'flatten', 'serialize', 'deserialize', 'hasPathSum',
        ];
        const needsTree = !solHandlesTreeConversion && (
            exactTreeFunctions.some(k => fnLower === k.toLowerCase()) ||
            (/TreeNode/.test(starterPy) && !/ListNode/.test(starterPy))
        );

        // Detect linked list functions — very conservative, only explicit LL names
        // AND only if solution code does NOT handle conversion internally
        const exactLLFunctions = [
            'hascycle', 'detectcycle', 'getdecimalvalue',
        ];
        const needsLL = !solHandlesLLConversion && (
            exactLLFunctions.some(k => fnLower === k.toLowerCase()) ||
            (/ListNode/.test(starterPy) && !/TreeNode/.test(starterPy) &&
                !solHandlesTreeConversion)
        );

        // Detect special API functions
        const needsBadVersionAPI = fnLower === 'firstbadversion';
        const needsGuessAPI = fnLower === 'guessnumber';

        // Detect multi-arg patterns
        const isLCA = fnLower.includes('lowestcommonancestor');
        const isBuildTree = fnLower === 'buildtree';

        return `
import json
import copy
import math

# --- Data Structure Helpers ---
class ListNode:
    def __init__(self, val=0, next=None):
        self.val = val
        self.next = next

class TreeNode:
    def __init__(self, val=0, left=None, right=None):
        self.val = val
        self.left = left
        self.right = right

class Node:
    def __init__(self, val=0, neighbors=None, next=None, left=None, right=None, random=None):
        self.val = val
        self.neighbors = neighbors if neighbors is not None else []
        self.next = next
        self.left = left
        self.right = right
        self.random = random

def __list_to_linked(arr):
    if not arr: return None
    head = ListNode(arr[0])
    cur = head
    for v in arr[1:]:
        cur.next = ListNode(v)
        cur = cur.next
    return head

def __linked_to_list(head):
    result = []
    seen = set()
    while head and id(head) not in seen:
        seen.add(id(head))
        result.append(head.val)
        head = head.next
    return result

def __list_to_tree(arr):
    if not arr: return None
    root = TreeNode(arr[0])
    queue = [root]
    i = 1
    while queue and i < len(arr):
        node = queue.pop(0)
        if i < len(arr) and arr[i] is not None:
            node.left = TreeNode(arr[i])
            queue.append(node.left)
        i += 1
        if i < len(arr) and arr[i] is not None:
            node.right = TreeNode(arr[i])
            queue.append(node.right)
        i += 1
    return root

def __tree_to_list(root):
    if not root: return []
    result = []
    queue = [root]
    while queue:
        node = queue.pop(0)
        if node:
            result.append(node.val)
            queue.append(node.left)
            queue.append(node.right)
        else:
            result.append(None)
    while result and result[-1] is None:
        result.pop()
    return result

def __find_node_in_tree(root, val):
    """Find a TreeNode with the given value in the tree."""
    if not root: return None
    if root.val == val: return root
    left = __find_node_in_tree(root.left, val)
    if left: return left
    return __find_node_in_tree(root.right, val)

def __values_close(a, b, tol=1e-4):
    """Check if two values are close (for floating point comparison)."""
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) < tol
    return False

${needsBadVersionAPI ? `
# --- Special API: isBadVersion ---
__bad_version_answer = None
def isBadVersion(version):
    return version >= __bad_version_answer
` : ''}

${needsGuessAPI ? `
# --- Special API: guess ---
__guess_answer = None
def guess(num):
    if num == __guess_answer: return 0
    if num > __guess_answer: return -1
    return 1
` : ''}

${userCode}

# --- Test Runner ---
__tests = json.loads(r"""${tests}""")
__results = []
__needs_tree = ${needsTree ? 'True' : 'False'}
__needs_ll = ${needsLL ? 'True' : 'False'}
__is_class_based = ${isClassBased ? 'True' : 'False'}
__is_lca = ${isLCA ? 'True' : 'False'}
__is_build_tree = ${isBuildTree ? 'True' : 'False'}

# Find the solution function
solver = Solution() if 'Solution' in globals() else None
func = None

if solver:
    # Try the specified function name first
    if hasattr(solver, '${fnName}'):
        func = getattr(solver, '${fnName}')
    else:
        # Try to find any public method on Solution
        for attr in dir(solver):
            if not attr.startswith('_') and callable(getattr(solver, attr)):
                func = getattr(solver, attr)
                break

if not func:
    func = globals().get('${fnName}')

# If still not found, try common names
if not func:
    for name in ['solve', 'solution', '${fnName}']:
        if name in globals() and callable(globals()[name]):
            func = globals()[name]
            break

def __run_class_sequence(raw_input):
    if not isinstance(raw_input, list) or len(raw_input) != 2 or not isinstance(raw_input[0], list) or not isinstance(raw_input[1], list):
        return False, None, 'Class-based test requires [operations, args] sequence'
    ops, op_args = raw_input[0], raw_input[1]
    if not ops or len(ops) != len(op_args):
        return False, None, 'Mismatched class operations and arguments'
    cls_name = ops[0]
    cls = globals().get(cls_name)
    if not isinstance(cls, type):
        return False, None, f'Class {cls_name} not found'
    init_args = op_args[0] if isinstance(op_args[0], list) else []
    instance = cls(*init_args)
    outputs = [None]
    for method_name, call_args in zip(ops[1:], op_args[1:]):
        if method_name.startswith('_') or not hasattr(instance, method_name):
            return False, None, f'Method {method_name} not found on {cls_name}'
        m = getattr(instance, method_name)
        args_list = call_args if isinstance(call_args, list) else [call_args]
        outputs.append(m(*args_list))
    return True, outputs, None

for tc in __tests:
    try:
        if __is_class_based:
            ok, actual_seq, seq_err = __run_class_sequence(tc.get('input'))
            if not ok:
                __results.append({'passed': False, 'expected': tc.get('output'), 'actual': seq_err, 'input': tc.get('input'), 'error': seq_err})
                continue
            expected_json = json.dumps(tc.get('output'), sort_keys=True)
            actual_json = json.dumps(actual_seq, sort_keys=True)
            __results.append({'passed': expected_json == actual_json, 'expected': tc.get('output'), 'actual': actual_seq, 'input': tc.get('input')})
            continue

${needsBadVersionAPI ? `
        # Set the bad version answer from expected output
        __bad_version_answer = tc['output']
` : ''}

${needsGuessAPI ? `
        # Set the guess answer from expected output
        __guess_answer = tc['output']
` : ''}

        if func:
            inputs = copy.deepcopy(tc['input'])
            
            # --- Auto-convert inputs for tree problems ---
            if __needs_tree:
                if __is_lca:
                    # lowestCommonAncestor(root, p, q) — first arg is tree array, 2nd & 3rd are node values
                    if len(inputs) >= 3 and isinstance(inputs[0], list):
                        tree_root = __list_to_tree(inputs[0])
                        p_node = __find_node_in_tree(tree_root, inputs[1])
                        q_node = __find_node_in_tree(tree_root, inputs[2])
                        if p_node and q_node:
                            result = func(tree_root, p_node, q_node)
                        else:
                            result = func(tree_root, inputs[1], inputs[2])
                        # LCA returns a node, convert to its value
                        if isinstance(result, TreeNode):
                            result = result.val
                        expected_json = json.dumps(tc['output'], sort_keys=True)
                        actual_json = json.dumps(result, sort_keys=True)
                        passed = expected_json == actual_json or __values_close(tc['output'], result)
                        __results.append({'passed': passed, 'expected': tc['output'], 'actual': result, 'input': tc['input']})
                        continue
                elif __is_build_tree:
                    # buildTree(list1, list2) — both args are plain lists (preorder+inorder or inorder+postorder)
                    result = func(*inputs)
                    if isinstance(result, TreeNode):
                        result = __tree_to_list(result)
                    expected_json = json.dumps(tc['output'], sort_keys=True)
                    actual_json = json.dumps(result, sort_keys=True)
                    passed = expected_json == actual_json
                    __results.append({'passed': passed, 'expected': tc['output'], 'actual': result, 'input': tc['input']})
                    continue
                else:
                    # General tree function: convert first array arg to TreeNode
                    converted = []
                    first_converted = False
                    for i, inp in enumerate(inputs):
                        if isinstance(inp, list) and not first_converted:
                            converted.append(__list_to_tree(inp))
                            first_converted = True
                        elif isinstance(inp, list) and first_converted and __needs_tree:
                            # Second list arg might also be a tree (e.g. mergeTrees)
                            converted.append(__list_to_tree(inp))
                        else:
                            converted.append(inp)
                    inputs = converted
            
            # --- Auto-convert inputs for linked list problems ---
            if __needs_ll:
                converted = []
                for inp in inputs:
                    if isinstance(inp, list) and all(isinstance(x, (int, float)) for x in inp):
                        converted.append(__list_to_linked(inp))
                    else:
                        converted.append(inp)
                inputs = converted
            
            original_first = copy.deepcopy(inputs[0]) if inputs and not isinstance(inputs[0], (ListNode, TreeNode, type(None))) else None
            result = func(*inputs)
            
            # Handle in-place mutation
            if result is None and inputs:
                first_arg = inputs[0]
                if isinstance(first_arg, list) and original_first is not None and first_arg != original_first:
                    result = first_arg
                elif isinstance(first_arg, ListNode):
                    result = __linked_to_list(first_arg)
                elif isinstance(first_arg, TreeNode):
                    result = __tree_to_list(first_arg)
            
            # Convert ListNode/TreeNode results to lists for comparison
            if isinstance(result, ListNode):
                result = __linked_to_list(result)
            elif isinstance(result, TreeNode):
                result = __tree_to_list(result)
            
            expected_json = json.dumps(tc['output'], sort_keys=True)
            actual_json = json.dumps(result, sort_keys=True)
            passed = expected_json == actual_json or __values_close(tc['output'], result)
            __results.append({'passed': passed, 'expected': tc['output'], 'actual': result, 'input': tc['input']})
        else:
            __results.append({'passed': False, 'expected': tc['output'], 'actual': 'Function ${fnName} not found', 'input': tc['input']})
    except Exception as e:
        __results.append({'passed': False, 'expected': tc['output'], 'actual': f'Error: {e}', 'input': tc['input'], 'error': str(e)})

print('__TEST_RESULTS__' + json.dumps(__results))
`;
    }

    // For other languages, we can optionally append a dummy main to make it compile successfully.
    let wrappedCode = userCode;
    if (language === 'c' && !userCode.includes('main(')) {
        wrappedCode += '\n\nint main() {\n    return 0;\n}\n';
    }
    if (language === 'cpp' && !userCode.includes('main(')) {
        wrappedCode += '\n\nint main() {\n    return 0;\n}\n';
    }
    if (language === 'java' && !userCode.includes('public static void main')) {
        wrappedCode += '\n\nclass Main {\n    public static void main(String[] args) {\n    }\n}\n';
    }

    return wrappedCode;
}

/**
 * Parse test results from execution output.
 */
export function parseTestResults(output) {
    const marker = '__TEST_RESULTS__';
    const idx = output.indexOf(marker);
    if (idx === -1) return null;
    try {
        return JSON.parse(output.substring(idx + marker.length));
    } catch {
        return null;
    }
}
