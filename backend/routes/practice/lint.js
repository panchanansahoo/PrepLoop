import fs from 'fs';
import vm from 'vm';
import os from 'os';
import path from 'path';
import { authenticateToken } from '../../middleware/auth.ts';
import { codeExecutionLimiter } from '../../middleware/rateLimiter.js';
import {
  execFileAsync,
  detectDangerousCode,
  SANDBOX_ENV,
} from '../../utils/executeCode.js';
import { createLogger } from '../../utils/structuredLogger.js';

const logger = createLogger('practice-lint');
const MAX_LINT_CODE_LENGTH = Number.parseInt(process.env.MAX_LINT_CODE_LENGTH || '100000', 10);

const normalizeLintLanguage = (value = '') => {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  const aliases = {
    js: 'javascript',
    node: 'javascript',
    py: 'python',
    python3: 'python',
    cxx: 'cpp',
    'c++': 'cpp',
  };
  return aliases[raw] || raw;
};

const resolveCommand = async (candidates = []) => {
  for (const cmd of candidates) {
    try {
      await execFileAsync(cmd, ['--version'], { timeout: 3000, env: SANDBOX_ENV });
      return cmd;
    } catch {
      // try next command
    }
  }
  return null;
};

const resolvePythonCommand = () => resolveCommand(['python3', 'python', 'py']);

const extractPythonSyntaxError = (stderr = '') => {
  const output = String(stderr || '');
  const lineMatch = output.match(/line\s+(\d+)/i);
  const line = lineMatch?.[1] ? Number(lineMatch[1]) : 1;

  const lines = output
    .split('\n')
    .map((lineText) => lineText.trimEnd())
    .filter(Boolean);

  let col = 1;
  const caretLine = lines.find((lineText) => lineText.includes('^'));
  if (caretLine) {
    col = Math.max(1, caretLine.indexOf('^') + 1);
  }

  const syntaxLine =
    lines.find((lineText) => lineText.trim().startsWith('SyntaxError')) || 'Syntax error';
  return {
    line: Number.isFinite(line) ? line : 1,
    col,
    severity: 'error',
    message: syntaxLine.trim(),
  };
};

const extractCompilerSyntaxErrors = (stderr = '', fallbackMessage = 'Syntax error') => {
  const output = String(stderr || '')
    .replace(/\u001b\[[0-9;]*m/g, '') // eslint-disable-line no-control-regex
    .replace(/\r/g, '');
  const lines = output.split('\n');
  const errors = [];

  const colonLineColStyle = /:(\d+):(\d+):\s*(fatal error|error|warning)[:\s]+(.+)$/i;
  const parenLineColStyle = /\((\d+),(\d+)\):\s*(fatal error|error|warning)[:\s]+(.+)$/i;
  const lineOnlyStyle = /:(\d+):\s*(fatal error|error|warning)[:\s]+(.+)$/i;
  const pythonicLineOnlyStyle = /line\s+(\d+).*?(fatal error|error|warning)[:\s]+(.+)$/i;

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i] || '';

    const colonLineColMatch = lineText.match(colonLineColStyle);
    if (colonLineColMatch) {
      errors.push({
        line: Number(colonLineColMatch[1]) || 1,
        col: Number(colonLineColMatch[2]) || 1,
        severity: colonLineColMatch[3].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: colonLineColMatch[4].trim(),
      });
      continue;
    }

    const parenLineColMatch = lineText.match(parenLineColStyle);
    if (parenLineColMatch) {
      errors.push({
        line: Number(parenLineColMatch[1]) || 1,
        col: Number(parenLineColMatch[2]) || 1,
        severity: parenLineColMatch[3].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: parenLineColMatch[4].trim(),
      });
      continue;
    }

    const lineOnlyMatch = lineText.match(lineOnlyStyle);
    if (lineOnlyMatch) {
      const pointerLine = lines[i + 2] || '';
      const caretIndex = pointerLine.indexOf('^');
      errors.push({
        line: Number(lineOnlyMatch[1]) || 1,
        col: caretIndex >= 0 ? caretIndex + 1 : 1,
        severity: lineOnlyMatch[2].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: lineOnlyMatch[3].trim(),
      });
      continue;
    }

    const pythonicLineOnlyMatch = lineText.match(pythonicLineOnlyStyle);
    if (pythonicLineOnlyMatch) {
      errors.push({
        line: Number(pythonicLineOnlyMatch[1]) || 1,
        col: 1,
        severity: pythonicLineOnlyMatch[2].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: pythonicLineOnlyMatch[3].trim(),
      });
      continue;
    }
  }

  if (errors.length > 0) return errors.slice(0, 20);

  const firstMeaningfulLine = lines
    .map((lineText) => lineText.trim())
    .find(
      (lineText) =>
        lineText && !lineText.startsWith('^') && !lineText.includes('compilation terminated')
    );

  return [{ line: 1, col: 1, severity: 'error', message: firstMeaningfulLine || fallbackMessage }];
};

export function registerPracticeLintRoutes(router) {
  router.post('/lint', authenticateToken, codeExecutionLimiter, async (req, res) => {
    const { code, language } = req.body || {};

    if (!language || typeof language !== 'string') {
      return res.status(400).json({
        success: false,
        errors: [{ line: 1, col: 1, severity: 'error', message: 'Language is required' }],
      });
    }

    if (typeof code !== 'string') {
      return res.status(400).json({
        success: false,
        errors: [{ line: 1, col: 1, severity: 'error', message: 'Code must be a string' }],
      });
    }

    if (code.length > MAX_LINT_CODE_LENGTH) {
      return res.status(413).json({
        success: false,
        errors: [
          {
            line: 1,
            col: 1,
            severity: 'error',
            message: `Code is too large for live linting. Limit is ${MAX_LINT_CODE_LENGTH} characters.`,
          },
        ],
      });
    }

    const normalizedLanguage = normalizeLintLanguage(language);

    try {
      if (!code.trim()) {
        return res.json({ success: true, errors: [], checkedWith: 'none' });
      }

      const dangerousViolation = detectDangerousCode(code, normalizedLanguage);
      if (dangerousViolation) {
        return res.status(400).json({
          success: false,
          errors: [{ line: 1, col: 1, severity: 'error', message: dangerousViolation }],
        });
      }

      if ((normalizedLanguage === 'c' || normalizedLanguage === 'cpp') && (
        /(?:^|\n)\s*#\s*include\s*"/m.test(code) ||
        /(?:^|\n)\s*#\s*include\s*<[^>]*[\\/.]{2}[^>]*>/m.test(code)
      )) {
        return res.status(400).json({
          success: false,
          errors: [{ line: 1, col: 1, severity: 'error', message: 'Local or relative #include paths are not permitted' }],
        });
      }

      if (normalizedLanguage === 'javascript') {
        try {
          new vm.Script(code);
          return res.json({ success: true, errors: [], checkedWith: 'js-parser' });
        } catch (err) {
          const raw = String(err?.stack || err?.message || 'Syntax error');
          const lineMatch = raw.match(/<anonymous>:(\d+)(?::(\d+))?/);
          const line = lineMatch?.[1] ? Math.max(1, Number(lineMatch[1])) : 1;
          const col = lineMatch?.[2] ? Math.max(1, Number(lineMatch[2])) : 1;
          return res.json({
            success: true,
            checkedWith: 'js-parser',
            errors: [
              { line, col, severity: 'error', message: String(err?.message || 'Syntax error') },
            ],
          });
        }
      }

      if (normalizedLanguage === 'python') {
        const pythonCmd = await resolvePythonCommand();
        if (!pythonCmd) {
          return res.json({
            success: true,
            checkedWith: 'python-unavailable',
            errors: [
              {
                line: 1,
                col: 1,
                severity: 'warning',
                message: 'Python runtime not found for server lint checks',
              },
            ],
          });
        }

        const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
        const lintFile = path.join(lintDir, 'lint.py');
        try {
          await fs.promises.writeFile(lintFile, code, 'utf-8');
          await execFileAsync(pythonCmd, ['-m', 'py_compile', lintFile], {
            timeout: 8000,
            cwd: lintDir,
            env: SANDBOX_ENV,
          });
          return res.json({ success: true, errors: [], checkedWith: 'python-py-compile' });
        } catch (lintErr) {
          const stderr = lintErr?.stderr
            ? lintErr.stderr.toString()
            : lintErr?.message || 'Syntax error';
          return res.json({
            success: true,
            checkedWith: 'python-py-compile',
            errors: [extractPythonSyntaxError(stderr)],
          });
        } finally {
          try {
            await fs.promises.rm(lintDir, { recursive: true, force: true });
          } catch (cleanupErr) {
            logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
          }
        }
      }

      if (normalizedLanguage === 'c') {
        const cCmd = await resolveCommand(['gcc', 'clang', 'C:\\Program Files\\LLVM\\bin\\clang.exe']);
        if (!cCmd) {
          return res.json({
            success: true,
            checkedWith: 'c-unavailable',
            errors: [
              {
                line: 1,
                col: 1,
                severity: 'warning',
                message: 'C compiler not found for server lint checks',
              },
            ],
          });
        }

        const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
        const lintFile = path.join(lintDir, 'lint.c');
        try {
          await fs.promises.writeFile(lintFile, code, 'utf-8');
          await execFileAsync(cCmd, ['-fsyntax-only', lintFile], {
            timeout: 8000,
            cwd: lintDir,
            env: SANDBOX_ENV,
          });
          return res.json({ success: true, errors: [], checkedWith: 'c-compiler' });
        } catch (lintErr) {
          const stderr = lintErr?.stderr
            ? lintErr.stderr.toString()
            : lintErr?.message || 'C syntax error';
          return res.json({
            success: true,
            checkedWith: 'c-compiler',
            errors: extractCompilerSyntaxErrors(stderr, 'C syntax error'),
          });
        } finally {
          try {
            await fs.promises.rm(lintDir, { recursive: true, force: true });
          } catch (cleanupErr) {
            logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
          }
        }
      }

      if (normalizedLanguage === 'cpp') {
        const cppCmd = await resolveCommand([
          'g++',
          'clang++',
          'C:\\Program Files\\LLVM\\bin\\clang++.exe',
        ]);
        if (!cppCmd) {
          return res.json({
            success: true,
            checkedWith: 'cpp-unavailable',
            errors: [
              {
                line: 1,
                col: 1,
                severity: 'warning',
                message: 'C++ compiler not found for server lint checks',
              },
            ],
          });
        }

        const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
        const lintFile = path.join(lintDir, 'lint.cpp');
        try {
          await fs.promises.writeFile(lintFile, code, 'utf-8');
          await execFileAsync(cppCmd, ['-fsyntax-only', lintFile], {
            timeout: 8000,
            cwd: lintDir,
            env: SANDBOX_ENV,
          });
          return res.json({ success: true, errors: [], checkedWith: 'cpp-compiler' });
        } catch (lintErr) {
          const stderr = lintErr?.stderr
            ? lintErr.stderr.toString()
            : lintErr?.message || 'C++ syntax error';
          return res.json({
            success: true,
            checkedWith: 'cpp-compiler',
            errors: extractCompilerSyntaxErrors(stderr, 'C++ syntax error'),
          });
        } finally {
          try {
            await fs.promises.rm(lintDir, { recursive: true, force: true });
          } catch (cleanupErr) {
            logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
          }
        }
      }

      if (normalizedLanguage === 'java') {
        const javacCmd = await resolveCommand(['javac']);
        if (!javacCmd) {
          return res.json({
            success: true,
            checkedWith: 'java-unavailable',
            errors: [
              {
                line: 1,
                col: 1,
                severity: 'warning',
                message: 'Java compiler not found for server lint checks',
              },
            ],
          });
        }

        const classMatch = code.match(/public\s+class\s+(\w+)/);
        const className = classMatch?.[1] || 'Main';
        const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
        const generatedClassName = `${className}_${Date.now()}`;
        const lintFile = path.join(lintDir, `${generatedClassName}.java`);

        // Keep public class name aligned with filename to avoid false mismatch errors.
        const adjustedCode = classMatch?.[1]
          ? code.replace(/public\s+class\s+\w+/, `public class ${generatedClassName}`)
          : code;

        try {
          await fs.promises.writeFile(lintFile, adjustedCode, 'utf-8');
          await execFileAsync(javacCmd, [lintFile], {
            timeout: 10000,
            cwd: lintDir,
            env: SANDBOX_ENV,
          });
          return res.json({ success: true, errors: [], checkedWith: 'javac' });
        } catch (lintErr) {
          const stderr = lintErr?.stderr
            ? lintErr.stderr.toString()
            : lintErr?.message || 'Java syntax error';
          return res.json({
            success: true,
            checkedWith: 'javac',
            errors: extractCompilerSyntaxErrors(stderr, 'Java syntax error'),
          });
        } finally {
          try {
            await fs.promises.rm(lintDir, { recursive: true, force: true });
          } catch (cleanupErr) {
            logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
          }
        }
      }

      return res.json({ success: true, checkedWith: 'unsupported', errors: [] });
    } catch (error) {
      logger.error('Code lint error', { error: error?.message });
      const message = process.env.NODE_ENV === 'production'
        ? 'Failed to lint code'
        : (error?.message || 'Failed to lint code');
      return res.status(500).json({
        success: false,
        errors: [
          { line: 1, col: 1, severity: 'error', message },
        ],
      });
    }
  });
}
