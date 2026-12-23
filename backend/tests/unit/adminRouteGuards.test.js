import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  deleteUser: vi.fn(),
  invalidateUserRole: vi.fn(),
}));

vi.mock('../../db/supabaseClient.js', () => ({
  supabaseAdmin: {
    from: mocks.from,
    auth: { admin: { deleteUser: mocks.deleteUser } },
  },
}));

vi.mock('../../middleware/auth.ts', () => ({
  authenticateToken: (req, res, next) => {
    const uid = req.headers['x-test-user'];
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });
    req.user = { id: String(uid), role: req.headers['x-test-role'] || 'user' };
    next();
  },
  requireAdmin: (req, res, next) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    next();
  },
  invalidateUserRole: mocks.invalidateUserRole,
}));

import adminRouter from '../../routes/admin.js';

async function withServer(fn) {
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRouter);
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const ADMIN_HEADERS = {
  'Content-Type': 'application/json',
  'x-test-user': 'admin-1',
  'x-test-role': 'admin',
};

describe('Admin route guards & moderation (/api/admin)', () => {
  beforeEach(() => {
    mocks.from.mockReset();
    mocks.deleteUser.mockReset();
    mocks.invalidateUserRole.mockReset();
  });

  it('rejects unauthenticated (401) and non-admin (403) callers', async () => {
    await withServer(async (base) => {
      const unauth = await fetch(`${base}/api/admin/content`);
      expect(unauth.status).toBe(401);

      const nonAdmin = await fetch(`${base}/api/admin/content`, {
        headers: { 'x-test-user': 'u-1', 'x-test-role': 'user' },
      });
      expect(nonAdmin.status).toBe(403);
    });
  });

  it('PUT /users/:id/role validates allowed roles and blocks self-demotion', async () => {
    await withServer(async (base) => {
      const badRole = await fetch(`${base}/api/admin/users/u-2/role`, {
        method: 'PUT',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ role: 'superadmin' }),
      });
      expect(badRole.status).toBe(400);

      const selfDemote = await fetch(`${base}/api/admin/users/admin-1/role`, {
        method: 'PUT',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ role: 'user' }),
      });
      expect(selfDemote.status).toBe(400);
      expect(mocks.from).not.toHaveBeenCalled();
    });
  });

  it('PUT /users/:id/role returns 404 when missing and invalidates role cache on update', async () => {
    mocks.from.mockImplementation(() => ({
      update: () => ({
        eq: (_col, val) => ({
          select: () => ({
            maybeSingle: () => Promise.resolve(
              val === 'missing'
                ? { data: null, error: null }
                : { data: { id: val, role: 'hr' }, error: null }
            ),
          }),
        }),
      }),
    }));

    await withServer(async (base) => {
      const missing = await fetch(`${base}/api/admin/users/missing/role`, {
        method: 'PUT',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ role: 'hr' }),
      });
      expect(missing.status).toBe(404);
      expect(mocks.invalidateUserRole).not.toHaveBeenCalled();

      const ok = await fetch(`${base}/api/admin/users/u-2/role`, {
        method: 'PUT',
        headers: ADMIN_HEADERS,
        body: JSON.stringify({ role: 'hr' }),
      });
      expect(ok.status).toBe(200);
      expect(mocks.invalidateUserRole).toHaveBeenCalledWith('u-2');
    });
  });

  it('DELETE /users/:id blocks self-deletion', async () => {
    await withServer(async (base) => {
      const res = await fetch(`${base}/api/admin/users/admin-1`, {
        method: 'DELETE',
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(400);
      expect(mocks.deleteUser).not.toHaveBeenCalled();
    });
  });

  it('GET /content and DELETE /content/:type/:id reject invalid types', async () => {
    await withServer(async (base) => {
      const getBad = await fetch(`${base}/api/admin/content?type=invalid`, {
        headers: ADMIN_HEADERS,
      });
      expect(getBad.status).toBe(400);

      const delBad = await fetch(`${base}/api/admin/content/invalid/123`, {
        method: 'DELETE',
        headers: ADMIN_HEADERS,
      });
      expect(delBad.status).toBe(400);
    });
  });

  it('DELETE /question-sets/:id returns 404 when missing and 200 when deleted', async () => {
    mocks.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    }));

    await withServer(async (base) => {
      const missing = await fetch(`${base}/api/admin/question-sets/qs-missing`, {
        method: 'DELETE',
        headers: ADMIN_HEADERS,
      });
      expect(missing.status).toBe(404);
    });

    mocks.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          single: () => Promise.resolve({ data: { id: 'qs-1' }, error: null }),
        }),
      }),
      delete: () => ({
        eq: () => Promise.resolve({ error: null }),
      }),
    }));

    await withServer(async (base) => {
      const ok = await fetch(`${base}/api/admin/question-sets/qs-1`, {
        method: 'DELETE',
        headers: ADMIN_HEADERS,
      });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ message: 'Question set deleted successfully' });
    });
  });

  it('GET /question-sets/:id/attempts classifies attempt statuses and aggregates summary counts', async () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const past = new Date(Date.now() - 3600_000).toISOString();
    mocks.from.mockImplementation((table) => {
      if (table === 'admin_question_sets') {
        return {
          select: () => ({
            eq: () => ({
              single: () => Promise.resolve({
                data: { id: 'qs-1', title: 'Frontend Set', questions: [{}, {}, {}] },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: () => Promise.resolve({
                data: [
                  { id: 'a1', stage: 'Technical', current_question_index: 1, responses: [{ role: 'candidate' }], expires_at: future, completed_at: null, submitted_at: null, created_at: past },
                  { id: 'a2', stage: 'Technical', current_question_index: 3, responses: [{ role: 'candidate' }, { role: 'interviewer' }], expires_at: future, completed_at: past, submitted_at: past, created_at: past },
                  { id: 'a3', stage: 'HR', current_question_index: 2, responses: [], expires_at: future, completed_at: past, submitted_at: null, created_at: past },
                  { id: 'a4', stage: 'Technical', current_question_index: 0, responses: [], expires_at: past, completed_at: null, submitted_at: null, created_at: past },
                ],
                error: null,
              }),
            }),
          }),
        }),
      };
    });

    await withServer(async (base) => {
      const res = await fetch(`${base}/api/admin/question-sets/qs-1/attempts`, {
        headers: ADMIN_HEADERS,
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.summary).toEqual({ activeCount: 1, completedCount: 2, totalCount: 4 });
      expect(body.attempts.map((a) => a.status)).toEqual(['in_progress', 'submitted', 'completed', 'expired']);
      expect(body.attempts[0]).toMatchObject({ currentQuestionNumber: 2, totalQuestions: 3, answersCount: 1 });
    });
  });
});
