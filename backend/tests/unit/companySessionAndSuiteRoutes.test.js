import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  deleteSavedInterview: vi.fn(),
  quotaGetStatus: vi.fn(() => ({ mode: 'normal', degraded: false })),
  quotaCheckUserCap: vi.fn(() => ({ allowed: true, remaining: 5 })),
}));

vi.mock('../../db/supabaseClient.js', () => ({
  supabaseAdmin: {
    from: mocks.from,
  },
}));

vi.mock('../../middleware/auth.ts', () => ({
  authenticateToken: (req, res, next) => {
    const uid = req.headers['x-test-user'];
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });
    req.user = { id: String(uid), role: req.headers['x-test-role'] || 'user' };
    next();
  },
  optionalAuth: (req, _res, next) => {
    const uid = req.headers['x-test-user'];
    req.user = uid ? { id: String(uid), role: req.headers['x-test-role'] || 'user' } : null;
    next();
  },
}));

vi.mock('../../middleware/apiRateLimiter.js', () => ({
  customInterviewLimiter: (_req, _res, next) => next(),
}));

vi.mock('../../services/deleteSavedInterview.js', () => ({
  deleteSavedInterview: mocks.deleteSavedInterview,
}));

vi.mock('../../services/quotaGuard.js', () => ({
  DEGRADATION_MODES: { NORMAL: 'normal' },
  quotaGuard: {
    getStatus: mocks.quotaGetStatus,
    checkUserCap: mocks.quotaCheckUserCap,
  },
}));

import sessionRouter, { sanitizeOpeningQuestion } from '../../routes/company-interview/session.js';
import interviewSuiteRouter from '../../routes/interview-suite.js';

async function withServer(mountPath, router, fn) {
  const app = express();
  app.use(express.json());
  app.use(mountPath, router);
  const server = app.listen(0);
  await once(server, 'listening');
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

const USER_HEADERS = {
  'Content-Type': 'application/json',
  'x-test-user': 'user-1',
  'x-test-role': 'user',
};

describe('sanitizeOpeningQuestion helper', () => {
  it('replaces placeholders, strips schedule/meta text, and ensures a real opening question', () => {
    const raw =
      'Hi [Candidate Name], I am [Interviewer Name]. We will spend about 30 minutes: intro and Q&A. Any questions about the format before we start?';
    const cleaned = sanitizeOpeningQuestion(raw, 'Behavioral', 'Asha', 'Rohan Rao');
    expect(cleaned).toContain('Asha');
    expect(cleaned).toContain('Rohan Rao');
    expect(cleaned).not.toMatch(/\[Candidate Name\]|\[Interviewer Name\]/i);
    expect(cleaned).not.toMatch(/questions about the format/i);
    expect(cleaned).not.toMatch(/spend about 30 minutes/i);
    expect(cleaned).toMatch(/introduce yourself/i);
  });

  it('adds a technical prompt when a technical opening lacks a question', () => {
    const cleaned = sanitizeOpeningQuestion('Welcome to the session.', 'Technical');
    expect(cleaned).toMatch(/technical project/i);
  });
});

describe('Company interview session routes (/api/company-interview)', () => {
  beforeEach(() => {
    mocks.from.mockReset();
    mocks.deleteSavedInterview.mockReset();
    mocks.quotaGetStatus.mockClear();
    mocks.quotaCheckUserCap.mockClear();
  });

  it('GET /quota-status returns quota status and userCap', async () => {
    await withServer('/api/company-interview', sessionRouter, async (base) => {
      const res = await fetch(`${base}/api/company-interview/quota-status`, {
        headers: { 'x-test-user': 'user-1' },
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.mode).toBe('normal');
      expect(body.userCap).toEqual({ allowed: true, remaining: 5 });
      expect(mocks.quotaCheckUserCap).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'user-1' })
      );
    });
  });

  it('GET/PUT/DELETE /checkpoints/:sessionId validate auth, keys, and optimistic version checks', async () => {
    const validKey = 'session_abc_12345';
    await withServer('/api/company-interview', sessionRouter, async (base) => {
      const unauth = await fetch(`${base}/api/company-interview/checkpoints/${validKey}`);
      expect(unauth.status).toBe(401);

      const badKey = await fetch(`${base}/api/company-interview/checkpoints/short`, {
        headers: USER_HEADERS,
      });
      expect(badKey.status).toBe(400);

      const badVersion = await fetch(`${base}/api/company-interview/checkpoints/${validKey}`, {
        method: 'PUT',
        headers: USER_HEADERS,
        body: JSON.stringify({ payload: { step: 2 }, version: 0 }),
      });
      expect(badVersion.status).toBe(400);

      // Stale version should return saved: false without upserting
      const upsertSpy = vi.fn();
      mocks.from.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { version: 5 }, error: null }),
            }),
          }),
        }),
        upsert: upsertSpy,
      }));

      const stale = await fetch(`${base}/api/company-interview/checkpoints/${validKey}`, {
        method: 'PUT',
        headers: USER_HEADERS,
        body: JSON.stringify({ payload: { step: 2 }, version: 3 }),
      });
      expect(stale.status).toBe(200);
      expect(await stale.json()).toEqual({ saved: false, version: 5 });
      expect(upsertSpy).not.toHaveBeenCalled();

      // Newer version upserts cleanly
      mocks.from.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: () => Promise.resolve({ data: { version: 2 }, error: null }),
            }),
          }),
        }),
        upsert: () => ({
          select: () => ({
            single: () => Promise.resolve({ data: { version: 3, updated_at: '2026-12-23T00:00:00Z' }, error: null }),
          }),
        }),
        delete: () => ({
          eq: () => ({
            eq: () => Promise.resolve({ error: null }),
          }),
        }),
      }));

      const saved = await fetch(`${base}/api/company-interview/checkpoints/${validKey}`, {
        method: 'PUT',
        headers: USER_HEADERS,
        body: JSON.stringify({ payload: { step: 3 }, version: 3 }),
      });
      expect(saved.status).toBe(200);
      expect((await saved.json()).saved).toBe(true);

      const del = await fetch(`${base}/api/company-interview/checkpoints/${validKey}`, {
        method: 'DELETE',
        headers: USER_HEADERS,
      });
      expect(del.status).toBe(200);
      expect(await del.json()).toEqual({ deleted: true });
    });
  });

  it('GET /sessions returns [] for guest and maps rows for authenticated user', async () => {
    await withServer('/api/company-interview', sessionRouter, async (base) => {
      const guest = await fetch(`${base}/api/company-interview/sessions`);
      expect(guest.status).toBe(200);
      expect(await guest.json()).toEqual([]);
      expect(mocks.from).not.toHaveBeenCalled();

      mocks.from.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            order: () => ({
              range: () => Promise.resolve({
                data: [
                  {
                    id: '11111111-1111-1111-1111-111111111111',
                    session_id: 's-1',
                    interview_type: 'Technical',
                    company_focus: 'Google',
                    difficulty_level: 'hard',
                    interview_score: 88,
                    performance_metrics: { role: 'L4 SWE', stage: 'Technical' },
                    transcript: [],
                    recommendations: 'Strong systems thinking',
                    completed_at: '2026-12-23T00:00:00Z',
                    created_at: '2026-12-23T00:00:00Z',
                  },
                ],
                error: null,
              }),
            }),
          }),
        }),
      }));

      const authed = await fetch(`${base}/api/company-interview/sessions`, {
        headers: { 'x-test-user': 'user-1' },
      });
      expect(authed.status).toBe(200);
      const list = await authed.json();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ company: 'Google', overall_score: 88, role: 'L4 SWE' });
    });
  });

  it('GET /sessions/:id enforces auth (401), ID format (400), and returns 404 when absent', async () => {
    mocks.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      }),
    }));

    await withServer('/api/company-interview', sessionRouter, async (base) => {
      const unauth = await fetch(`${base}/api/company-interview/sessions/sess_123`);
      expect(unauth.status).toBe(401);

      const badId = await fetch(`${base}/api/company-interview/sessions/bad%20id!`, {
        headers: USER_HEADERS,
      });
      expect(badId.status).toBe(400);

      const missing = await fetch(`${base}/api/company-interview/sessions/sess_missing`, {
        headers: USER_HEADERS,
      });
      expect(missing.status).toBe(404);
    });
  });

  it('DELETE /sessions/:id delegates to deleteSavedInterview', async () => {
    mocks.deleteSavedInterview.mockResolvedValueOnce(undefined);
    await withServer('/api/company-interview', sessionRouter, async (base) => {
      const res = await fetch(`${base}/api/company-interview/sessions/sess_42`, {
        method: 'DELETE',
        headers: USER_HEADERS,
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ success: true, deleted: true });
      expect(mocks.deleteSavedInterview).toHaveBeenCalledWith(expect.anything(), 'user-1', 'sess_42');
    });
  });
});

describe('Interview suite routes (/api/interview-suite)', () => {
  beforeEach(() => {
    mocks.from.mockReset();
  });

  it('GET /mentor/slots returns [] gracefully when relation does not exist (42P01)', async () => {
    mocks.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          gte: () => ({
            order: () => ({
              limit: () => Promise.resolve({ data: null, error: { code: '42P01', message: 'relation does not exist' } }),
            }),
          }),
        }),
      }),
    }));

    await withServer('/api/interview-suite', interviewSuiteRouter, async (base) => {
      const res = await fetch(`${base}/api/interview-suite/mentor/slots`);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ slots: [] });
    });
  });

  it('POST /mentor/slots enforces mentor/admin role and valid future time window', async () => {
    await withServer('/api/interview-suite', interviewSuiteRouter, async (base) => {
      const forbidden = await fetch(`${base}/api/interview-suite/mentor/slots`, {
        method: 'POST',
        headers: USER_HEADERS,
        body: JSON.stringify({ startsAt: '2030-01-01T10:00:00Z', endsAt: '2030-01-01T11:00:00Z' }),
      });
      expect(forbidden.status).toBe(403);

      const past = await fetch(`${base}/api/interview-suite/mentor/slots`, {
        method: 'POST',
        headers: { ...USER_HEADERS, 'x-test-role': 'mentor' },
        body: JSON.stringify({ startsAt: '2020-01-01T10:00:00Z', endsAt: '2020-01-01T11:00:00Z' }),
      });
      expect(past.status).toBe(400);

      const inverted = await fetch(`${base}/api/interview-suite/mentor/slots`, {
        method: 'POST',
        headers: { ...USER_HEADERS, 'x-test-role': 'admin' },
        body: JSON.stringify({ startsAt: '2030-01-02T10:00:00Z', endsAt: '2030-01-01T10:00:00Z' }),
      });
      expect(inverted.status).toBe(400);
    });
  });

  it('POST /mentor/book rejects invalid slotId, handles 409 already booked, and rolls back on booking failure', async () => {
    await withServer('/api/interview-suite', interviewSuiteRouter, async (base) => {
      const bad = await fetch(`${base}/api/interview-suite/mentor/book`, {
        method: 'POST',
        headers: USER_HEADERS,
        body: JSON.stringify({ slotId: 'not-a-number' }),
      });
      expect(bad.status).toBe(400);

      mocks.from.mockImplementation(() => ({
        select: () => ({
          eq: () => ({
            single: () => Promise.resolve({ data: { id: 9, is_booked: true }, error: null }),
          }),
        }),
      }));

      const conflict = await fetch(`${base}/api/interview-suite/mentor/book`, {
        method: 'POST',
        headers: USER_HEADERS,
        body: JSON.stringify({ slotId: 9 }),
      });
      expect(conflict.status).toBe(409);

      // Simulate insert failure -> should release is_booked back to false
      const rollbackEq = vi.fn(() => Promise.resolve({ error: null }));
      const rollbackUpdate = vi.fn(() => ({ eq: rollbackEq }));
      mocks.from.mockImplementation((table) => {
        if (table === 'mentor_mock_slots') {
          return {
            select: () => ({
              eq: () => ({
                single: () => Promise.resolve({ data: { id: 10, mentor_id: 'm-1', is_booked: false }, error: null }),
              }),
            }),
            update: (vals) => {
              if (vals.is_booked === false) return rollbackUpdate(vals);
              return {
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      single: () => Promise.resolve({ data: { id: 10, is_booked: true }, error: null }),
                    }),
                  }),
                }),
              };
            },
          };
        }
        return {
          insert: () => ({
            select: () => ({
              single: () => Promise.resolve({ data: null, error: new Error('db write failed') }),
            }),
          }),
        };
      });

      const fail = await fetch(`${base}/api/interview-suite/mentor/book`, {
        method: 'POST',
        headers: USER_HEADERS,
        body: JSON.stringify({ slotId: 10 }),
      });
      expect(fail.status).toBe(500);
      expect(rollbackUpdate).toHaveBeenCalledWith({ is_booked: false });
      expect(rollbackEq).toHaveBeenCalledWith('id', 10);
    });
  });

  it('GET /doubts tolerates missing table and POST /doubts validates auth and required fields', async () => {
    mocks.from.mockImplementation(() => ({
      select: () => ({
        order: () => ({
          limit: () => Promise.resolve({ data: null, error: { code: '42P01', message: 'relation does not exist' } }),
        }),
      }),
    }));

    await withServer('/api/interview-suite', interviewSuiteRouter, async (base) => {
      const list = await fetch(`${base}/api/interview-suite/doubts`);
      expect(list.status).toBe(200);
      expect(await list.json()).toEqual({ threads: [] });

      const unauth = await fetch(`${base}/api/interview-suite/doubts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetType: 'problem', targetId: '1', title: 'Help', content: 'Why?' }),
      });
      expect(unauth.status).toBe(401);

      const invalid = await fetch(`${base}/api/interview-suite/doubts`, {
        method: 'POST',
        headers: USER_HEADERS,
        body: JSON.stringify({ targetType: 'problem' }),
      });
      expect(invalid.status).toBe(400);
    });
  });
});
