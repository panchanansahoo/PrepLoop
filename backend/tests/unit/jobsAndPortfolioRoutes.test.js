import { describe, it, expect, beforeEach, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  resolveShortLink: vi.fn(),
  reviewRealProject: vi.fn(),
}));

vi.mock('../../db/supabaseClient.js', () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock('../../middleware/auth.ts', () => ({
  authenticateToken: (req, res, next) => {
    const uid = req.headers['x-test-user'];
    if (!uid) return res.status(401).json({ error: 'Unauthorized' });
    req.user = {
      id: String(uid),
      role: req.headers['x-test-role'] || 'user',
    };
    next();
  },
  requireAdmin: (req, res, next) => {
    if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Forbidden' });
    next();
  },
  optionalAuth: (req, _res, next) => {
    const uid = req.headers['x-test-user'];
    req.user = uid
      ? { id: String(uid), role: req.headers['x-test-role'] || 'user' }
      : null;
    next();
  },
}));

vi.mock('../../middleware/apiRateLimiter.js', () => ({
  aiEndpointsLimiter: (_req, _res, next) => next(),
}));

vi.mock('../../middleware/uploadProtection.js', () => ({
  uploadEndpointsLimiter: (_req, _res, next) => next(),
  requireValidFileSignature: () => (_req, _res, next) => next(),
}));

vi.mock('../../services/portfolioShortLinkService.js', () => ({
  createShortLink: vi.fn(),
  reservePortfolioSlug: vi.fn(),
  resolveShortLink: mocks.resolveShortLink,
}));

vi.mock('../../services/codeReviewService.ts', () => ({
  reviewRealProject: mocks.reviewRealProject,
}));

import jobsRouter from '../../routes/jobs.js';
import portfolioRouter from '../../routes/portfolio.js';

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

describe('Jobs routes (/api/jobs)', () => {
  beforeEach(() => {
    mocks.from.mockReset();
  });

  it('GET /:id rejects non-numeric external IDs with 404 without hitting DB', async () => {
    await withServer('/api/jobs', jobsRouter, async (base) => {
      const res = await fetch(`${base}/api/jobs/external-linkedin-abc`);
      expect(res.status).toBe(404);
      expect(mocks.from).not.toHaveBeenCalled();
    });
  });

  it('GET /:id returns active listing and hides inactive listings from non-admins', async () => {
    mocks.from.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            single: () => Promise.resolve({ data: null, error: { code: 'PGRST116' } }),
          }),
          single: () => Promise.resolve({
            data: { id: 7, title: 'Backend Engineer', is_active: false },
            error: null,
          }),
        }),
      }),
    }));

    await withServer('/api/jobs', jobsRouter, async (base) => {
      const guestRes = await fetch(`${base}/api/jobs/7`);
      expect(guestRes.status).toBe(404);

      const adminRes = await fetch(`${base}/api/jobs/7`, {
        headers: { 'x-test-user': 'admin-1', 'x-test-role': 'admin' },
      });
      expect(adminRes.status).toBe(200);
      expect(adminRes.headers.get('cache-control')).toBe('no-store');
      const body = await adminRes.json();
      expect(body.title).toBe('Backend Engineer');
    });
  });

  it('POST / enforces auth (401), admin role (403), and required fields (400)', async () => {
    await withServer('/api/jobs', jobsRouter, async (base) => {
      const unauth = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'SWE', company: 'Acme', description: 'Build' }),
      });
      expect(unauth.status).toBe(401);

      const nonAdmin = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-1' },
        body: JSON.stringify({ title: 'SWE', company: 'Acme', description: 'Build' }),
      });
      expect(nonAdmin.status).toBe(403);

      const invalid = await fetch(`${base}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'a-1', 'x-test-role': 'admin' },
        body: JSON.stringify({ title: 'Only Title' }),
      });
      expect(invalid.status).toBe(400);
    });
  });
});

describe('Portfolio routes (/api/portfolio)', () => {
  beforeEach(() => {
    mocks.from.mockReset();
    mocks.resolveShortLink.mockReset();
    mocks.reviewRealProject.mockReset();
  });

  it('POST /profiles/parse-linkedin validates input and parses export text', async () => {
    await withServer('/api/portfolio', portfolioRouter, async (base) => {
      const empty = await fetch(`${base}/api/portfolio/profiles/parse-linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-1' },
        body: JSON.stringify({ exportText: '   ' }),
      });
      expect(empty.status).toBe(400);

      const ok = await fetch(`${base}/api/portfolio/profiles/parse-linkedin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-1' },
        body: JSON.stringify({ exportText: 'Jane Doe\nSenior Software Engineer at Acme\nSkills: React, Node.js' }),
      });
      expect(ok.status).toBe(200);
      const body = await ok.json();
      expect(body.parsed).toBeTruthy();
    });
  });

  it('GET /short-links/:slug/resolve redirects valid http(s) URLs and rejects javascript: URLs', async () => {
    await withServer('/api/portfolio', portfolioRouter, async (base) => {
      mocks.resolveShortLink.mockResolvedValueOnce('javascript:alert(1)');
      const unsafe = await fetch(`${base}/api/portfolio/short-links/bad/resolve`, { redirect: 'manual' });
      expect(unsafe.status).toBe(404);

      mocks.resolveShortLink.mockResolvedValueOnce('https://preploop.me/p/jane');
      const safe = await fetch(`${base}/api/portfolio/short-links/jane/resolve`, { redirect: 'manual' });
      expect(safe.status).toBe(302);
      expect(safe.headers.get('location')).toBe('https://preploop.me/p/jane');
    });
  });

  it('POST /code-review requires repoUrl or code and delegates valid requests', async () => {
    mocks.reviewRealProject.mockResolvedValue({ score: 85, summary: 'Clean structure' });

    await withServer('/api/portfolio', portfolioRouter, async (base) => {
      const invalid = await fetch(`${base}/api/portfolio/code-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-1' },
        body: JSON.stringify({}),
      });
      expect(invalid.status).toBe(400);

      const ok = await fetch(`${base}/api/portfolio/code-review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'u-1' },
        body: JSON.stringify({ code: 'export const add = (a, b) => a + b;', language: 'javascript' }),
      });
      expect(ok.status).toBe(200);
      const body = await ok.json();
      expect(body.score).toBe(85);
      expect(mocks.reviewRealProject).toHaveBeenCalledTimes(1);
    });
  });
});
