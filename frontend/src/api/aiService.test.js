import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getAIStats,
  getInterviewHistory,
  getInterviewModes,
  getPerformanceTrends,
  startInterview,
  submitCodeReview,
} from './aiService';

describe('aiService interview history mapping', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem('token', 'test-token');
    vi.restoreAllMocks();
  });

  it('normalizes session_id to sessionId for interview history rows', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: 'row-1',
            session_id: 'session-123',
            interview_type: 'dsa',
            difficulty_level: 'medium',
            interview_score: 82,
          },
        ],
      }),
    });

    const result = await getInterviewHistory(1, 10);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.data).toHaveLength(1);
    expect(result.data[0].sessionId).toBe('session-123');
    expect(result.data[0].session_id).toBe('session-123');
    expect(result.data[0].score).toBe(8.2);
  });

  it('unwraps { success: true, data } envelopes for code review, interview start/modes, trends, and stats', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const target = String(url);
      if (target.includes('/csrf-token')) {
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) };
      }
      if (target.includes('/code-review')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              overall_score: 85,
              correctness_score: 90,
              efficiency_score: 80,
              communication_score: 75,
              strengths: ['Clean logic'],
              improvements: ['Add edge-case guard'],
            },
          }),
        };
      }
      if (target.includes('/interview/start')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              session_id: 'sess-99',
              interviewerGreeting: 'Hello candidate',
              problem: { statement: 'Reverse a linked list' },
            },
          }),
        };
      }
      if (target.includes('/interview/modes')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: {
              defaultMode: 'full_realtime',
              supportedModes: ['full_realtime', 'text_only'],
            },
          }),
        };
      }
      if (target.includes('/performance-trends')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: [{ interview_type: 'dsa', avg_score: 80, interview_count: 2 }],
          }),
        };
      }
      if (target.includes('/stats')) {
        return {
          ok: true,
          json: async () => ({
            success: true,
            data: { totalReviews: 4 },
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({ error: 'Not found' }) };
    });

    const review = await submitCodeReview(1, 'function f() {}', 'javascript');
    expect(review.overall_score).toBe(8.5);
    expect(review.scores.correctness).toBe(9);
    expect(review.feedback.strengths).toEqual(['Clean logic']);

    const started = await startInterview('dsa', 'medium');
    expect(started.sessionId).toBe('sess-99');
    expect(started.initial_question).toBe('Reverse a linked list');

    const modes = await getInterviewModes();
    expect(modes.supportedModes).toEqual(['full_realtime', 'text_only']);

    const trends = await getPerformanceTrends();
    expect(trends.total_attempts).toBe(2);
    expect(trends.average_score).toBe(8);
    expect(trends.best_category).toBe('dsa');

    const stats = await getAIStats();
    expect(stats.totalReviews).toBe(4);
  });
});
