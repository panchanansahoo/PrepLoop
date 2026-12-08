import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import {
  executeCode,
  executeSqlite,
  buildTestWrapper,
  detectDangerousCode,
} from '../../utils/executeCode.js';
import {
  enhancedSecurity,
  detectSuspiciousPatterns,
  resetSecurityState,
} from '../../middleware/securityEnhanced.js';
import { csrfProtection } from '../../middleware/csrf.js';
import { getAccessToken } from '../../middleware/auth.ts';
import { apiCacheMiddleware } from '../../middleware/apiCache.js';
import cacheManager from '../../utils/cacheManager.js';
import {
  buildCandidateInviteEmail,
  buildCandidateReminderEmail,
  generateCalendarIcs,
} from '../../utils/interviewMailer.js';
import GracefulShutdownManager from '../../utils/gracefulShutdown.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BACKEND_ROOT = path.resolve(__dirname, '../..');

describe('Backend Core, Auth, DB & Security Regression Fixes', () => {
  beforeEach(() => {
    resetSecurityState();
  });

  describe('executeCode & executeSqlite sandboxing', () => {
    it('blocks ATTACH DATABASE and load_extension in SQLite sandbox', async () => {
      const resAttach = await executeSqlite("ATTACH DATABASE '/tmp/pwn.db' AS pwn; SELECT 1;", {
        schemaId: 'ecommerce',
      });
      expect(resAttach.success).toBe(false);
      expect(resAttach.error).toMatch(/Security violation/i);

      const resExt = await executeSqlite("SELECT load_extension('/tmp/evil.so');", {
        schemaId: 'ecommerce',
      });
      expect(resExt.success).toBe(false);
      expect(resExt.error).toMatch(/Security violation/i);
    });

    it('enforces timeout on recursive CTE DoS in isolated SQLite child process without hanging event loop', async () => {
      const start = Date.now();
      const dosQuery = 'WITH RECURSIVE r(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM r) SELECT COUNT(*) FROM r;';
      const res = await executeSqlite(dosQuery, { timeout: 600 });
      const elapsed = Date.now() - start;

      expect(res.success).toBe(false);
      expect(res.error).toMatch(/timed out|timeout|abort/i);
      expect(elapsed).toBeLessThan(3500);
    });

    it('executes valid TypeScript code without SyntaxError', async () => {
      const tsCode = 'const add = (a: number, b: number): number => a + b; console.log(add(19, 23));';
      const res = await executeCode(tsCode, 'typescript');
      expect(res.success).toBe(true);
      expect(res.output).toBe('42');
    });

    it('blocks newly covered bypasses in detectDangerousCode', () => {
      expect(detectDangerousCode('import importlib\nimportlib.import_module("os")', 'python')).toContain('Security violation');
      expect(detectDangerousCode('const m = import("node:fs");', 'javascript')).toContain('Security violation');
      expect(detectDangerousCode('#include <fstream>\nint main(){return 0;}', 'cpp')).toContain('Security violation');
    });

    it('Python buildTestWrapper does not auto-pass broken class-based solutions or skip null-output cases', () => {
      const wrapped = buildTestWrapper(
        'class LRUCache:\n    def __init__(self, cap): pass\n    def get(self, k): return -999',
        'python',
        [
          { input: [['LRUCache', 'get'], [[2], [1]]], output: [null, -1] },
          { input: ['invalid'], output: null },
        ],
        'LRUCache',
        'class LRUCache:\n    def __init__(self, capacity: int): pass'
      );

      expect(wrapped).not.toContain("{'passed': True, 'expected': 'class', 'actual': 'class'");
      expect(wrapped).not.toContain("if tc.get('output') is None:\n            continue");
    });
  });

  describe('securityEnhanced false positives & bodyless POSTs', () => {
    it('allows ellipses (...) in JSON body on non-code routes without blocking IP', () => {
      const req = {
        ip: '203.0.113.10',
        method: 'POST',
        originalUrl: '/api/feedback',
        headers: { 'content-type': 'application/json' },
        query: {},
        body: { message: 'Great platform... would love more SQL tasks..' },
      };
      expect(detectSuspiciousPatterns(req)).toBeNull();

      const middleware = enhancedSecurity();
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
      const next = vi.fn();
      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
    });

    it('still detects actual path traversal sequences in query or body', () => {
      expect(
        detectSuspiciousPatterns({
          originalUrl: '/api/user/profile',
          query: { file: '../../etc/passwd' },
          body: {},
        })
      ).not.toBeNull();
    });

    it('permits bodyless POST requests without Content-Type header', () => {
      const middleware = enhancedSecurity();
      const req = {
        ip: '203.0.113.11',
        method: 'POST',
        originalUrl: '/api/auth/logout',
        headers: {},
        query: {},
        body: {},
      };
      const res = { status: vi.fn().mockReturnThis(), json: vi.fn(), setHeader: vi.fn() };
      const next = vi.fn();
      middleware(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('CSRF & Bearer/Cookie fallback alignment', () => {
    it('does not bypass CSRF when Authorization header is empty Bearer', () => {
      const req = {
        method: 'POST',
        headers: {
          authorization: 'Bearer   ',
          cookie: 'preploop_access=cookie_jwt',
        },
        path: '/api/user/profile',
      };
      const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
      let nextCalled = false;
      csrfProtection(req, res, () => { nextCalled = true; });
      expect(nextCalled).toBe(false);
      expect(res.statusCode).toBe(403);
    });

    it('getAccessToken does not fall back to cookie when Authorization header is explicitly present', () => {
      const req = {
        headers: {
          authorization: 'Bearer   ',
          cookie: 'preploop_access=cookie_jwt',
        },
      };
      expect(getAccessToken(req)).toBeNull();
    });
  });

  describe('apiCacheMiddleware & CacheManager fixes', () => {
    it('skips caching GET responses when x-api-key header is present', () => {
      const mw = apiCacheMiddleware();
      const originalJson = vi.fn();
      const req = {
        method: 'GET',
        originalUrl: '/api/employer/candidates',
        headers: { 'x-api-key': 'pl_live_secret_123' },
      };
      const res = {
        statusCode: 200,
        json: originalJson,
        setHeader: vi.fn(),
        getHeader: vi.fn(),
      };
      const next = vi.fn();
      mw(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.json).toBe(originalJson);
    });

    it('CacheManager cleanupStaleEntries removes expired expiresAt entries and matchPattern escapes regex chars', () => {
      cacheManager.memoryCache.clear();
      cacheManager._setMemory('expired_key', { ok: true }, -1);
      cacheManager._setMemory('fresh_key', { ok: true }, 60);

      cacheManager.cleanupStaleEntries();
      expect(cacheManager.memoryCache.has('expired_key')).toBe(false);
      expect(cacheManager.memoryCache.has('fresh_key')).toBe(true);
      cacheManager.memoryCache.clear();

      expect(() => cacheManager.matchPattern('GET:anon:/api/test', '*/api/(a+)+[invalid*')).not.toThrow();
      expect(cacheManager.matchPattern('GET:anon:/api/v1.0/test', '*v1.0*')).toBe(true);
      expect(cacheManager.matchPattern('GET:anon:/api/v1X0/test', '*v1.0*')).toBe(false);
    });
  });

  describe('interviewMailer HTML & ICS injection prevention', () => {
    it('escapes HTML payloads in invite and reminder emails', () => {
      const invite = buildCandidateInviteEmail({
        candidateEmail: 'c@example.com',
        candidateName: '<script>alert(1)</script>',
        questionSetTitle: '<img src=x onerror=alert(2)>',
        customMessage: '<svg onload=alert(3)>',
      });
      expect(invite.html).not.toContain('<script>');
      expect(invite.html).not.toContain('<img src=x');
      expect(invite.html).not.toContain('<svg onload');
      expect(invite.html).toContain('&lt;script&gt;');

      const reminder = buildCandidateReminderEmail({
        candidateEmail: 'c@example.com',
        candidateName: '<script>alert(1)</script>',
        questionSetTitle: '<b>Test</b>',
        customMessage: '<iframe src="evil">',
      });
      expect(reminder.html).not.toContain('<script>');
      expect(reminder.html).not.toContain('<iframe');
    });

    it('strips CRLF from ICS organizer and joinUrl', () => {
      const ics = generateCalendarIcs({
        organizerName: 'Evil\r\nATTENDEE:mailto:attacker@evil.com',
        organizerEmail: 'hr@example.com\r\nMETHOD:CANCEL',
        joinUrl: 'https://preploop.me/join\r\nSUMMARY:Hacked',
      });
      expect(ics).not.toContain('\r\nATTENDEE:');
      expect(ics).not.toContain('\r\nMETHOD:CANCEL');
      expect(ics).not.toContain('\r\nSUMMARY:Hacked');
    });
  });

  describe('GracefulShutdownManager WebSocket & DB pool ordering', () => {
    it('closes WebSocket services and DB pool during shutdown without hanging', async () => {
      const mockServer = {
        on: vi.fn(),
        close: vi.fn((cb) => cb?.()),
        closeIdleConnections: vi.fn(),
        closeAllConnections: vi.fn(),
      };
      const closePool = vi.fn().mockResolvedValue(undefined);
      const wsClose = vi.fn();
      const exitSpy = vi.spyOn(process, 'exit').mockImplementation(() => undefined);

      const manager = new GracefulShutdownManager(mockServer, {
        shutdownTimeout: 1000,
        forceExitTimeout: 500,
        resources: {
          closePool,
          realtimeInterviewService: { close: wsClose },
        },
      });

      await manager.shutdown();
      expect(wsClose).toHaveBeenCalledTimes(1);
      expect(mockServer.closeIdleConnections).toHaveBeenCalledTimes(1);
      expect(closePool).toHaveBeenCalledTimes(1);
      expect(exitSpy).toHaveBeenCalledWith(0);
      exitSpy.mockRestore();
    });
  });

  describe('SQL/RLS migrations & endpoint hardening verification', () => {
    it('verifies SQL migrations have hardened RLS and SECURITY DEFINER privileges', () => {
      const adminSetsSql = fs.readFileSync(path.join(BACKEND_ROOT, 'db', 'migration_admin_question_sets.sql'), 'utf8');
      expect(adminSetsSql).not.toContain('WITH CHECK (true)');
      expect(adminSetsSql).toContain('DROP POLICY IF EXISTS "Anyone can submit interview responses"');

      const likesSql = fs.readFileSync(path.join(BACKEND_ROOT, 'db', 'migration_community_likes.sql'), 'utf8');
      expect(likesSql).toContain('SET search_path = public');
      expect(likesSql).toContain('REVOKE ALL ON FUNCTION public.increment_field');
      expect(likesSql).toContain('REVOKE ALL ON FUNCTION public.increment_blog_view');

      const inviteeSql = fs.readFileSync(path.join(BACKEND_ROOT, 'db', 'migration_invitee_email_allowlist.sql'), 'utf8');
      expect(inviteeSql).toContain('REVOKE ALL ON FUNCTION public.is_invitee_email_allowed');

      const activitySql = fs.readFileSync(path.join(BACKEND_ROOT, 'db', 'schema_activity.sql'), 'utf8');
      expect(activitySql).toContain('ALTER TABLE user_activity ENABLE ROW LEVEL SECURITY');
    });

    it('verifies index.js secures /metrics and /api/docs in production', () => {
      const indexSrc = fs.readFileSync(path.join(BACKEND_ROOT, 'index.js'), 'utf8');
      expect(indexSrc).toContain('timingSafeEqual');
      expect(indexSrc).not.toContain('req.query.key');
      expect(indexSrc).toContain('docsAuthGuard');
      expect(indexSrc).toContain('nonce-');
    });
  });
});
