import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import { once } from 'node:events';
import type { Server } from 'node:http';
import { analyzeResumeJobGap } from '../../services/resumeGapAnalysisService.ts';
import router from '../../routes/prepSheets.js';

const rows = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../../middleware/auth.ts', () => ({
  authenticateToken(req: any, res: any, next: any) {
    if (!req.headers['test-user']) return res.sendStatus(401);
    req.user = { id: req.headers['test-user'] };
    next();
  },
}));

vi.mock('../../db/supabaseClient.js', () => ({
  supabaseAdmin: {
    from() {
      const filters: Record<string, string> = {};
      return {
        upsert(row: any, opts: any) {
          expect(opts).toEqual({ onConflict: 'user_id,analysis_id', ignoreDuplicates: true });
          const key = row.user_id + '/' + row.analysis_id;
          if (!rows.has(key)) rows.set(key, row.sheet);
          return { error: null };
        },
        select() {
          return this;
        },
        eq(name: string, value: string) {
          filters[name] = value;
          return this;
        },
        maybeSingle() {
          const sheet = rows.get(filters.user_id + '/' + filters.analysis_id);
          return { data: sheet ? { sheet } : null };
        },
      };
    },
  },
}));

describe('private prep-sheet handoff', () => {
  const token = 'test-token-for-agent-integration-1234';
  const input = {
    resumeText: 'I write Java for large production environments.',
    jobDescription: 'Develop applications using Python and SQL.',
    company: 'Example',
  };
  const realFetch = globalThis.fetch;
  let url: string;
  let server: Server;
  let submitted: any;

  beforeEach(async () => {
    vi.stubEnv('PREP_AGENT_TOKEN', token);
    vi.stubEnv('PREP_AGENT_URL', 'http://agent.test');
    const app = express();
    app.use(express.json());
    app.use(router);
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (resource, init) => {
        expect(String(resource)).toBe('http://agent.test/v1/analyze');
        submitted = JSON.parse(init.body);
        return Response.json({
          saved: false,
          sheet: {
            analysisId: submitted.analysisId,
            createdAt: new Date().toISOString(),
            jobTitle: '',
            matchScore: 0,
            matchedSkills: [],
            missingSkills: ['Python', 'SQL'],
            practiceQuestions: [
              { question: 'Explain a join', hint: 'Keys', sample_answer: 'Use a matching key.' },
            ],
            talkingPoints: ['Discuss databases'],
          },
        });
      })
    );
  });

  afterEach(() => {
    server.close();
    rows.clear();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('binds saves and retries to one user and one validated sheet', async () => {
    const { retryTicket, saved, ...sheet } = await analyzeResumeJobGap(input, 'alice');
    expect(saved).toBe(false);
    expect(submitted.company).toBeUndefined();
    const post = (route: string, body: unknown, headers: Record<string, string>) =>
      realFetch(url + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      });
    const save = { ticket: submitted.saveTicket, sheet };
    expect((await post('/internal', save, {})).status).toBe(401);
    expect((await post('/internal', save, { authorization: 'Bearer ' + token })).status).toBe(200);
    expect((await post('/retry', { ticket: retryTicket }, { 'test-user': 'bob' })).status).toBe(
      403
    );
    expect(
      (await post('/retry', { ticket: retryTicket + 'x' }, { 'test-user': 'alice' })).status
    ).toBe(403);
    expect((await post('/retry', { ticket: retryTicket }, { 'test-user': 'alice' })).status).toBe(
      200
    );
    expect(rows.size).toBe(1);
    const detail = url + '/' + sheet.analysisId;
    expect((await realFetch(detail)).status).toBe(401);
    expect((await realFetch(detail, { headers: { 'test-user': 'bob' } })).status).toBe(404);
    expect(
      await (await realFetch(detail, { headers: { 'test-user': 'alice' } })).json()
    ).toMatchObject(sheet);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('fails closed on malformed service output or a timeout', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ matchScore: 100 }));
    await expect(analyzeResumeJobGap(input, 'alice')).rejects.toThrow();
    vi.mocked(fetch).mockRejectedValueOnce(new Error('timeout'));
    await expect(analyzeResumeJobGap(input, 'alice')).rejects.toThrow('timeout');
    expect(rows.size).toBe(0);
  });
});
