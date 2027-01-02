import { describe, expect, it, vi, beforeEach } from 'vitest';
import { supabaseAdmin } from '../../db/supabaseClient.js';

vi.mock('../../middleware/auth.ts', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    authenticateToken: (req, _res, next) => {
      req.user = req.__testUser || { id: 'user-outsider', email: 'outsider@example.com', role: 'user' };
      next();
    },
    optionalAuth: (req, _res, next) => {
      if (req.__testUser) req.user = req.__testUser;
      next();
    },
  };
});

import peerInterviewRouter from '../../routes/peerInterview.js';
import fs from 'node:fs';
import path from 'node:path';

function getRouteHandlers(router, method, routePath) {
  const layer = router.stack.find(
    (entry) => entry.route && entry.route.path === routePath && entry.route.methods[method],
  );
  if (!layer) throw new Error(`Route not found: ${method.toUpperCase()} ${routePath}`);
  return layer.route.stack.map((s) => s.handle);
}

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('IDOR & Authorization Hardening Regression Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('company-interview/session.js source-level authorization invariants', () => {
    const sessionCode = fs.readFileSync(
      path.resolve(process.cwd(), 'routes/company-interview/session.js'),
      'utf8',
    );

    it('requires authenticated email for singleUseInvite and does not leak reserved email', () => {
      expect(sessionCode).not.toContain('This single-use invite is reserved for ${singleUseInvite.email}');
      expect(sessionCode).toContain('This single-use invite is not authorized for your account');
      expect(sessionCode).toContain('Authentication is required to use this single-use invite');
    });

    it('requires authenticated email for allowedEmails instead of trusting req.body.userEmail', () => {
      expect(sessionCode).not.toContain('const candidateEmail = req.user?.email || req.body?.userEmail;');
      expect(sessionCode).toContain('Authentication is required to access this private interview');
    });

    it('enforces ownership when resuming an existing attempt', () => {
      expect(sessionCode).toContain('existingAttempt.user_id && existingAttempt.user_id !== req.user?.id');
      expect(sessionCode).toContain('You are not authorized to resume this interview attempt');
    });
  });

  describe('peerInterview.js authorization & race protection', () => {
    it('GET /:roomCode returns only minimal public allowlist to non-participants', async () => {
      const mockRoom = {
        id: 'room-1',
        room_code: 'PREP-ABCDEF',
        status: 'active',
        language: 'javascript',
        interviewer_id: 'user-host',
        candidate_id: 'user-cand',
        code_snapshot: 'const secret = 42;',
        feedback_notes: 'strong hire',
        scores: { total: 95 },
        problem_id: 'two-sum',
      };

      vi.spyOn(supabaseAdmin, 'from').mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: mockRoom, error: null }),
          }),
        }),
      });

      const handlers = getRouteHandlers(peerInterviewRouter, 'get', '/:roomCode');
      const req = { params: { roomCode: 'PREP-ABCDEF' }, user: { id: 'user-outsider', role: 'user' } };
      const res = createMockRes();
      await handlers[handlers.length - 1](req, res);

      expect(res.statusCode).toBe(200);
      expect(res.body.room).toEqual({
        room_code: 'PREP-ABCDEF',
        status: 'active',
        language: 'javascript',
        has_candidate: true,
      });
      expect(res.body.room.code_snapshot).toBeUndefined();
      expect(res.body.room.interviewer_id).toBeUndefined();
      expect(res.body.room.candidate_id).toBeUndefined();
    });

    it('POST /:roomCode/join returns 403 when room is already assigned to another candidate', async () => {
      const mockRoom = {
        id: 'room-1',
        room_code: 'PREP-ABCDEF',
        status: 'active',
        interviewer_id: 'user-host',
        candidate_id: 'user-cand',
        code_snapshot: 'const privateCode = true;',
      };

      vi.spyOn(supabaseAdmin, 'from').mockReturnValue({
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: mockRoom, error: null }),
          }),
        }),
      });

      const handlers = getRouteHandlers(peerInterviewRouter, 'post', '/:roomCode/join');
      const req = { params: { roomCode: 'PREP-ABCDEF' }, user: { id: 'user-outsider', role: 'user' } };
      const res = createMockRes();
      await handlers[handlers.length - 1](req, res);

      expect(res.statusCode).toBe(403);
      expect(res.body.room).toBeUndefined();
    });
  });
});
