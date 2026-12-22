import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';

const dbMocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock('../../db/supabaseClient.js', () => ({
  supabaseAdmin: { from: dbMocks.from },
}));

vi.mock('../../middleware/auth.ts', () => ({
  authenticateToken: (req, res, next) => {
    const uid = req.headers['x-test-user'];
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });
    req.user = { id: String(uid) };
    next();
  },
  optionalAuth: (req, _res, next) => {
    const uid = req.headers['x-test-user'];
    req.user = uid ? { id: String(uid) } : null;
    next();
  },
}));

vi.mock('../../middleware/apiRateLimiter.js', () => ({
  aiEndpointsLimiter: (_req, _res, next) => next(),
}));

vi.mock('../../middleware/usageQuota.ts', () => ({
  usageQuota: () => (_req, _res, next) => next(),
}));

import {
  RealtimeInterviewService,
  safeSend,
  getReconnectTtlMs,
  DEFAULT_RECONNECT_TTL_MS,
} from '../../services/realtimeInterviewService.js';
import cacheManager from '../../utils/cacheManager.js';
import dsaRouter from '../../routes/dsa.js';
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

describe('RealtimeInterviewService helpers & lifecycle', () => {
  const originalTtl = process.env.INTERVIEW_RECONNECT_TTL_MS;

  afterEach(() => {
    if (originalTtl === undefined) {
      delete process.env.INTERVIEW_RECONNECT_TTL_MS;
    } else {
      process.env.INTERVIEW_RECONNECT_TTL_MS = originalTtl;
    }
  });

  it('safeSend checks socket state, serializes JSON, and handles errors safely', () => {
    expect(safeSend(null, { ok: true })).toBe(false);
    expect(safeSend({ readyState: 3, send: vi.fn() }, { ok: true })).toBe(false);

    const send = vi.fn();
    expect(safeSend({ readyState: 1, send }, { hello: 'world' })).toBe(true);
    expect(send).toHaveBeenCalledWith('{"hello":"world"}');

    const stringSend = vi.fn();
    expect(safeSend({ readyState: 1, send: stringSend }, 'raw-text')).toBe(true);
    expect(stringSend).toHaveBeenCalledWith('raw-text');

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const throwingSend = vi.fn(() => { throw new Error('socket closed'); });
    expect(safeSend({ readyState: 1, send: throwingSend }, { a: 1 })).toBe(false);
    warnSpy.mockRestore();
  });

  it('getReconnectTtlMs honors valid overrides and falls back to default on invalid values', () => {
    delete process.env.INTERVIEW_RECONNECT_TTL_MS;
    expect(getReconnectTtlMs()).toBe(DEFAULT_RECONNECT_TTL_MS);

    process.env.INTERVIEW_RECONNECT_TTL_MS = '120000';
    expect(getReconnectTtlMs()).toBe(120000);

    process.env.INTERVIEW_RECONNECT_TTL_MS = '-500';
    expect(getReconnectTtlMs()).toBe(DEFAULT_RECONNECT_TTL_MS);

    process.env.INTERVIEW_RECONNECT_TTL_MS = 'not-a-number';
    expect(getReconnectTtlMs()).toBe(DEFAULT_RECONNECT_TTL_MS);
  });

  it('trims conversation history and evicts oldest entries cleanly', () => {
    const svc = new RealtimeInterviewService();
    const context = { conversation: Array.from({ length: 215 }, (_, i) => ({ id: i })) };
    svc._trimConversation(context);
    expect(context.conversation).toHaveLength(200);
    expect(context.conversation[0].id).toBe(15);

    const map = new Map([['k1', 1], ['k2', 2]]);
    const evicted = [];
    svc._evictOverflow(map, 2, (k, v) => evicted.push([k, v]));
    expect(map.has('k1')).toBe(false);
    expect(evicted).toEqual([['k1', 1]]);
  });

  it('close() clears intervals, timers, sessions, and terminates active clients', () => {
    const svc = new RealtimeInterviewService();
    const clearSpy = vi.spyOn(global, 'clearTimeout');
    const fakeTimer = setTimeout(() => {}, 60_000);
    const terminate = vi.fn();
    const wssClose = vi.fn();

    svc.heartbeatInterval = setInterval(() => {}, 60_000);
    svc.sessions.set('s1', { id: 's1' });
    svc.disconnectedSessions.set('s2', { timeoutTimer: fakeTimer });
    svc.wss = { clients: new Set([{ terminate }]), close: wssClose };

    svc.close();
    expect(svc.heartbeatInterval).toBeNull();
    expect(svc.sessions.size).toBe(0);
    expect(svc.disconnectedSessions.size).toBe(0);
    expect(terminate).toHaveBeenCalledTimes(1);
    expect(wssClose).toHaveBeenCalledTimes(1);
    expect(svc.wss).toBeNull();
    clearSpy.mockRestore();
  });
});

describe('DSA routes (/api/dsa)', () => {
  beforeEach(async () => {
    dbMocks.from.mockReset();
    cacheManager.isConnected = false;
    cacheManager.client = null;
    await cacheManager.clear();
  });

  it('GET /patterns transforms problem_count and serves cached result on repeat request', async () => {
    dbMocks.from.mockReturnValue({
      select: () => ({
        order: () => Promise.resolve({
          data: [{ id: 1, name: 'Two Pointers', problems: [{ count: 12 }] }],
          error: null,
        }),
      }),
    });

    await withServer('/api/dsa', dsaRouter, async (base) => {
      const r1 = await fetch(`${base}/api/dsa/patterns`);
      expect(r1.status).toBe(200);
      const b1 = await r1.json();
      expect(b1.patterns).toEqual([{ id: 1, name: 'Two Pointers', problem_count: 12 }]);

      const r2 = await fetch(`${base}/api/dsa/patterns`);
      expect(r2.status).toBe(200);
      expect(dbMocks.from).toHaveBeenCalledTimes(1); // served from cacheManager
    });
  });

  it('GET /patterns returns 500 when Supabase query fails', async () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    dbMocks.from.mockReturnValue({
      select: () => ({
        order: () => Promise.resolve({ data: null, error: new Error('db down') }),
      }),
    });

    await withServer('/api/dsa', dsaRouter, async (base) => {
      const res = await fetch(`${base}/api/dsa/patterns`);
      expect(res.status).toBe(500);
    });
    errSpy.mockRestore();
  });

  it('GET /patterns/:id returns 404 when missing and attaches user_status when authenticated', async () => {
    dbMocks.from.mockImplementation((table) => {
      if (table === 'patterns') {
        return {
          select: () => ({
            eq: (_col, val) => ({
              maybeSingle: () =>
                Promise.resolve(
                  val === 'missing'
                    ? { data: null, error: null }
                    : { data: { id: val, name: 'Sliding Window' }, error: null }
                ),
            }),
          }),
        };
      }
      if (table === 'problems') {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: () => Promise.resolve({
                  data: [
                    { id: 'p1', title: 'Longest Substring' },
                    { id: 'p2', title: 'Min Window' },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === 'user_progress') {
        return {
          select: () => ({
            eq: () => Promise.resolve({
              data: [{ problem_id: 'p1', status: 'solved' }],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    });

    await withServer('/api/dsa', dsaRouter, async (base) => {
      const missingRes = await fetch(`${base}/api/dsa/patterns/missing`);
      expect(missingRes.status).toBe(404);

      const okRes = await fetch(`${base}/api/dsa/patterns/sw`, {
        headers: { 'x-test-user': 'u-123' },
      });
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.pattern.name).toBe('Sliding Window');
      expect(body.problems).toEqual([
        { id: 'p1', title: 'Longest Substring', user_status: 'solved' },
        { id: 'p2', title: 'Min Window', user_status: 'not_started' },
      ]);
    });
  });
});

describe('Interview Suite routes (/api/interview-suite)', () => {
  it('POST /company/round-simulation-flow rejects unauthenticated and returns roadmap for authenticated requests', async () => {
    await withServer('/api/interview-suite', interviewSuiteRouter, async (base) => {
      const unauth = await fetch(`${base}/api/interview-suite/company/round-simulation-flow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ company: 'Amazon' }),
      });
      expect(unauth.status).toBe(401);

      const res = await fetch(`${base}/api/interview-suite/company/round-simulation-flow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-123' },
        body: JSON.stringify({ company: 'Amazon', role: 'SDE II', skillLevel: 'advanced' }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.company).toBe('Amazon');
      expect(body.difficulty).toBe('Hard');
      expect(Array.isArray(body.rounds)).toBe(true);
      expect(body.rounds.length).toBeGreaterThan(0);
      expect(body.roadmap).toBeTruthy();
    });
  });

  it('POST /communication/rubric-score returns bounded rubric scores and raw signal counts', async () => {
    await withServer('/api/interview-suite', interviewSuiteRouter, async (base) => {
      const res = await fetch(`${base}/api/interview-suite/communication/rubric-score`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-123' },
        body: JSON.stringify({
          answers: [
            'Before I start, can I assume the input is sorted? First I would use a binary search, second I would check edge cases, and finally I would verify O(log n) runtime with clear benchmarks.',
          ],
        }),
      });
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.overall).toBeGreaterThanOrEqual(0);
      expect(body.overall).toBeLessThanOrEqual(100);
      for (const score of Object.values(body.rubric)) {
        expect(score).toBeGreaterThanOrEqual(1);
        expect(score).toBeLessThanOrEqual(5);
      }
      expect(body.rawSignals.clarifyingCount).toBeGreaterThanOrEqual(1);
      expect(body.rawSignals.structureCount).toBeGreaterThanOrEqual(2);
    });
  });
});
