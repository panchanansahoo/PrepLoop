import { describe, it, expect, vi, beforeEach, afterAll, beforeAll } from 'vitest';
import express from 'express';
import http from 'node:http';
import {
  computeScoreDistribution,
  recordTurnScoreTelemetry,
  getPersistedScoreDistribution,
  SCORE_SCORED_EVENT,
} from '../../services/scoreCalibrationService.js';
import interactionRouter, { resetScoreDistributionStats } from '../../routes/company-interview/interaction.js';

describe('scoreCalibrationService & extracted coaching routes', () => {
  beforeEach(() => {
    resetScoreDistributionStats();
  });

  describe('computeScoreDistribution', () => {
    it('returns empty snapshot for empty or invalid inputs', () => {
      expect(computeScoreDistribution([])).toEqual({
        totalScores: 0,
        buckets: { '<50': 0, '50-64': 0, '65-79': 0, '80-89': 0, '>=90': 0 },
        avg: null,
        min: null,
        max: null,
      });
      expect(computeScoreDistribution([NaN, null as any, undefined as any]).totalScores).toBe(0);
    });

    it('buckets valid scores and computes accurate min/max/avg', () => {
      const dist = computeScoreDistribution([20, 55, 72, 84, 96]);
      expect(dist.totalScores).toBe(5);
      expect(dist.buckets).toEqual({ '<50': 1, '50-64': 1, '65-79': 1, '80-89': 1, '>=90': 1 });
      expect(dist.min).toBe(20);
      expect(dist.max).toBe(96);
      expect(dist.avg).toBe(65);
    });
  });

  describe('recordTurnScoreTelemetry', () => {
    it('logs interview.turn.scored events and skips non-finite values', () => {
      const logEvent = vi.fn();
      const telemetryService = { logEvent };

      expect(recordTurnScoreTelemetry({ score: NaN, telemetryService })).toBe(false);
      expect(logEvent).not.toHaveBeenCalled();

      expect(
        recordTurnScoreTelemetry({
          sessionId: 'sess-1',
          score: 82,
          difficultyTag: 'hard',
          evalProvider: 'groq',
          evalModelUsed: 'openai/gpt-oss-20b',
          stage: 'Technical',
          telemetryService,
        })
      ).toBe(true);

      expect(logEvent).toHaveBeenCalledWith(SCORE_SCORED_EVENT, {
        sessionId: 'sess-1',
        score: 82,
        difficultyTag: 'hard',
        evalProvider: 'groq',
        evalModelUsed: 'openai/gpt-oss-20b',
        stage: 'Technical',
      });
    });
  });

  describe('getPersistedScoreDistribution', () => {
    const createMockSupabase = (rows: any[], error: any = null) => ({
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            gte: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: rows, error }),
              }),
            }),
          }),
        }),
      }),
    });

    it('aggregates persisted rows with provider and difficulty breakdowns', async () => {
      const supabase = createMockSupabase([
        { payload: { score: 90, evalProvider: 'groq', difficultyTag: 'hard' } },
        { payload: { score: 70, evalProvider: 'gemini', difficultyTag: 'medium' } },
        { payload: { score: 40, evalProvider: 'groq', difficultyTag: 'easy' } },
      ]);

      const res = await getPersistedScoreDistribution({ supabase, windowDays: 7 });
      expect(res).not.toBeNull();
      expect(res?.source).toBe('supabase');
      expect(res?.totalScores).toBe(3);
      expect(res?.avg).toBe(67);
      expect(res?.byProvider.groq.totalScores).toBe(2);
      expect(res?.byProvider.gemini.totalScores).toBe(1);
      expect(res?.byDifficulty.hard.totalScores).toBe(1);

      const filtered = await getPersistedScoreDistribution({ supabase, evalProvider: 'groq' });
      expect(filtered?.totalScores).toBe(2);
    });

    it('returns null on Supabase error so caller can fall back to memory', async () => {
      const supabase = createMockSupabase([], { message: 'relation not found' });
      const res = await getPersistedScoreDistribution({ supabase });
      expect(res).toBeNull();
    });
  });

  describe('Extracted coaching routes mounted via interactionRouter', () => {
    const app = express();
    app.use(express.json());
    app.use('/api/company-interview', interactionRouter);
    let server: http.Server;
    let baseUrl = '';

    beforeAll(async () => {
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          baseUrl = `http://127.0.0.1:${port}`;
          resolve();
        });
      });
    });

    afterAll(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    it('serves /clarify validation error and /code-review-live short-circuit', async () => {
      const clarifyRes = await fetch(`${baseUrl}/api/company-interview/clarify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      expect(clarifyRes.status).toBe(400);

      const codeReviewRes = await fetch(`${baseUrl}/api/company-interview/code-review-live`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'const x = 1;' }),
      });
      expect(codeReviewRes.status).toBe(200);
      expect(await codeReviewRes.json()).toEqual({ observation: '' });
    });

    it('protects GET /score-distribution behind authentication', async () => {
      const res = await fetch(`${baseUrl}/api/company-interview/score-distribution`);
      expect([401, 403]).toContain(res.status);
    });
  });
});
