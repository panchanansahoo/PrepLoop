import { describe, it, expect, vi } from 'vitest';

// Stub outbound LLM calls so unit tests exercise routing/fallback logic deterministically offline
vi.mock('../../utils/aiClient.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    aiCallWithRetry: vi.fn(() => Promise.reject(new Error('offline unit test: LLM disabled'))),
  };
});

vi.mock('../../services/llmRouter.js', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    callFastReply: vi.fn(() => Promise.reject(new Error('offline unit test: LLM disabled'))),
  };
});

// Keep unit tests deterministic and isolated from live Upstash/Supabase quota counters
vi.mock('../../services/quotaGuard.js', async (importOriginal) => {
  const actual = await importOriginal();
  const mockGuard = {
    ...actual.quotaGuard,
    getCurrentMode: vi.fn(() => actual.DEGRADATION_MODES.NORMAL),
    isSpeculationAllowed: vi.fn(() => true),
    checkUserCap: vi.fn(() => ({ allowed: true, interviewsRemaining: 10, turnsRemaining: 40 })),
    recordUserInterview: vi.fn(),
    recordUserTurn: vi.fn(),
    canUseModel: vi.fn(() => ({ allowed: true })),
    markProviderFailing: vi.fn(),
    isProviderFailing: vi.fn(() => false),
    recordUsage: vi.fn(),
    syncProviderHeaders: vi.fn(),
    getStatus: vi.fn(() => ({ mode: actual.DEGRADATION_MODES.NORMAL })),
  };
  return {
    ...actual,
    quotaGuard: mockGuard,
    default: mockGuard,
  };
});

import {
  extractInterviewQaPairs,
  buildDeterministicInterviewReport,
  normalizeInterviewReport,
} from '../../routes/company-interview/evaluation.js';
import {
  decideNextTurnAction,
  detectDeterministicAnswerType,
  buildDecisionAlignedFollowUp,
} from '../../services/llmRouter.js';
import interactionRouter from '../../routes/company-interview/interaction.js';
import sessionRouter from '../../routes/company-interview/session.js';

function invokeRoute(router, path, method, body = {}) {
  return new Promise((resolve, reject) => {
    const layer = router.stack.find(
      (l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()],
    );
    if (!layer) {
      return reject(new Error(`Route ${method} ${path} not found`));
    }
    const req = {
      method: method.toUpperCase(),
      path,
      url: path,
      body,
      headers: {},
      ip: '127.0.0.1',
      user: { id: 'test-user-1' },
      on: () => {},
    };
    const res = {
      statusCode: 200,
      writableEnded: false,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(payload) {
        this.writableEnded = true;
        resolve({ status: this.statusCode, body: payload });
        return this;
      },
      on: () => {},
    };
    const handlers = layer.route.stack.map((s) => s.handle);
    let idx = 0;
    const next = (err) => {
      if (err) return reject(err);
      const fn = handlers[idx++];
      if (!fn) return;
      try {
        const maybePromise = fn(req, res, next);
        if (maybePromise && typeof maybePromise.catch === 'function') {
          maybePromise.catch(reject);
        }
      } catch (syncErr) {
        reject(syncErr);
      }
    };
    next();
  });
}

describe('Interview Reliability: TurnId Scoring, Synced Follow-ups, and Targeted Practice', () => {
  describe('1. Scoring reliability by turnId, valid zero, and excluded statuses', () => {
    it('ties out-of-order evaluations to their exact candidate turns by turnId', () => {
      const conversation = [
        { role: 'interviewer', content: 'Explain binary search.' },
        { role: 'candidate', turnId: 101, questionNumber: 1, question: 'Explain binary search.', content: 'Divide sorted search space in half in O(log n).' },
        { role: 'interviewer', content: 'Compare Redis and PostgreSQL.' },
        { role: 'candidate', turnId: 102, questionNumber: 2, question: 'Compare Redis and PostgreSQL.', content: 'Redis is in-memory; Postgres is disk-backed transactional.' },
        // Out-of-order: turn 102 finishes before turn 101
        { role: 'feedback', turnId: 102, score: 90, content: 'Great trade-offs comparison.' },
        { role: 'feedback', turnId: 101, score: 40, content: 'Missing overflow edge cases.' },
      ];

      const pairs = extractInterviewQaPairs(conversation);
      expect(pairs).toHaveLength(2);
      expect(pairs[0].turnId).toBe(101);
      expect(pairs[0].inlineScore).toBe(40);
      expect(pairs[0].feedback).toBe('Missing overflow edge cases.');
      expect(pairs[1].turnId).toBe(102);
      expect(pairs[1].inlineScore).toBe(90);
      expect(pairs[1].feedback).toBe('Great trade-offs comparison.');
    });

    it('preserves a valid 0 confirmed score and excludes skipped, estimated, and not_scored turns', () => {
      const zeroOnlyPairs = extractInterviewQaPairs([
        { role: 'candidate', turnId: 1, question: 'What is ACID?', content: 'Unrelated gibberish response with zero technical accuracy.' },
        { role: 'feedback', turnId: 1, score: 0, isEstimated: false, content: 'Completely inaccurate.' },
      ]);
      const zeroReport = buildDeterministicInterviewReport({
        company: 'Acme',
        role: 'Backend Engineer',
        stage: 'Technical',
        qaPairs: zeroOnlyPairs,
      });
      expect(zeroReport.overallScore).toBe(0);
      expect(zeroReport.questionBreakdown[0].score).toBe(0);

      const excludedOnlyPairs = extractInterviewQaPairs([
        { role: 'candidate', turnId: 1, question: 'Q1', content: '[Question skipped by candidate]', isSkipped: true },
        { role: 'feedback', turnId: 1, score: null, isSkipped: true, status: 'skipped' },
        { role: 'candidate', turnId: 2, question: 'Q2', content: 'Some answer.' },
        { role: 'feedback', turnId: 2, score: 75, isEstimated: true, status: 'estimated' },
        { role: 'candidate', turnId: 3, question: 'Q3', content: 'Another answer.' },
        { role: 'feedback', turnId: 3, score: null, isUnscored: true, status: 'not_scored' },
      ]);
      const excludedReport = buildDeterministicInterviewReport({
        company: 'Acme',
        role: 'Backend Engineer',
        stage: 'Technical',
        qaPairs: excludedOnlyPairs,
      });
      expect(excludedReport.overallScore).toBeNull();

      const mixedPairs = extractInterviewQaPairs([
        { role: 'candidate', turnId: 1, question: 'Q1', content: 'Confirmed answer' },
        { role: 'feedback', turnId: 1, score: 80, isEstimated: false },
        { role: 'candidate', turnId: 2, question: 'Q2', content: 'Estimated answer' },
        { role: 'feedback', turnId: 2, score: 20, isEstimated: true },
        { role: 'candidate', turnId: 3, question: 'Q3', content: 'Timed out eval' },
        { role: 'feedback', turnId: 3, score: null, isUnscored: true, status: 'not_scored' },
      ]);
      const mixedReport = normalizeInterviewReport(
        buildDeterministicInterviewReport({ company: 'Acme', role: 'SWE', stage: 'Technical', qaPairs: mixedPairs }),
        { qaPairs: mixedPairs, stage: 'Technical', company: 'Acme', role: 'SWE' },
      );
      expect(mixedReport.overallScore).toBe(80);
      expect(mixedReport.status).toBe('partially_scored');
      expect(mixedReport.questionBreakdown[1].isEstimated).toBe(true);
      expect(mixedReport.questionBreakdown[2].isUnscored).toBe(true);
    });
  });

  describe('2. Follow-up decision parity across normal and fallback paths', () => {
    const scenarios = [
      {
        name: 'specific claim / partial answer',
        userAnswer: 'We added a Redis write-through cache in front of Postgres to speed up lookups.',
        expectedAction: 'follow_up',
      },
      {
        name: 'vague short answer',
        userAnswer: 'I just used a database for it.',
        expectedAction: 'follow_up',
      },
      {
        name: 'off-topic answer',
        userAnswer: 'Yesterday I watched a football match and went for pizza with my friends.',
        expectedAction: 'next_question',
        expectedNeedsRedirect: true,
      },
      {
        name: 'topic covered with trade-offs',
        userAnswer: 'We compared read replicas versus Redis caching: caching cuts P99 latency in O(1) at the cost of stale reads and invalidation complexity, whereas read replicas preserve SQL queries with replication lag.',
        expectedAction: 'next_question',
      },
    ];

    it.each(scenarios)('aligns routing decision for $name', async ({ userAnswer, expectedAction, expectedNeedsRedirect }) => {
      const answerType = detectDeterministicAnswerType(userAnswer, 'How would you scale a read-heavy database endpoint?', {});
      const decision = decideNextTurnAction({
        topicFollowUpCount: 0,
        answerType,
        isLastQuestion: false,
        tradeOffsCovered: /trade[-\s]?off|replication lag|stale/i.test(userAnswer),
      });
      expect(decision.action).toBe(expectedAction);

      const normalFastReply = await invokeRoute(interactionRouter, '/fast-reply', 'POST', {
        company: 'Acme',
        role: 'Backend Engineer',
        stage: 'Technical',
        previousQuestion: 'How would you scale a read-heavy database endpoint?',
        userAnswer,
        questionNumber: 2,
        totalQuestions: 5,
        topicFollowUpCount: 0,
      });

      const followUpFallback = await invokeRoute(interactionRouter, '/follow-up', 'POST', {
        company: 'Acme',
        role: 'Backend Engineer',
        stage: 'Technical',
        previousQuestion: 'How would you scale a read-heavy database endpoint?',
        userAnswer,
        questionNumber: 2,
        totalQuestions: 5,
        topicFollowUpCount: 0,
      });

      expect(normalFastReply.body.nextAction).toBe(expectedAction);
      expect(followUpFallback.body.nextAction).toBe(expectedAction);
      expect(normalFastReply.body.topicFollowUpCount).toBe(followUpFallback.body.topicFollowUpCount);
      if (expectedNeedsRedirect) {
        expect(normalFastReply.body.needsRedirect).toBe(true);
        expect(followUpFallback.body.needsRedirect).toBe(true);
      }

      const alignedQuestion = buildDecisionAlignedFollowUp({
        answerType,
        decision,
        userAnswer,
        previousQuestion: 'How would you scale a read-heavy database endpoint?',
        stage: 'Technical',
        questionNumber: 2,
        totalQuestions: 5,
        topicFollowUpCount: 0,
        tradeOffsCovered: /trade[-\s]?off|replication lag|stale/i.test(userAnswer),
      });
      expect(alignedQuestion.followUpQuestion.length).toBeGreaterThan(10);
    });
  });

  describe('3. Targeted practice ("Explain trade-offs") across start, follow-up, and report', () => {
    it('asks trade-off comparison questions and scores explained vs missed trade-offs', async () => {
      const startRes = await invokeRoute(sessionRouter, '/start', 'POST', {
        company: 'Google',
        role: 'Backend Engineer',
        stage: 'Technical',
        focusArea: 'Explain trade-offs',
        totalQuestions: 5,
      });
      expect(startRes.body.question).toMatch(/compare|trade-offs?|alternative/i);
      expect(startRes.body.focusArea).toBe('Explain trade-offs');

      const followRes = await invokeRoute(interactionRouter, '/fast-reply', 'POST', {
        company: 'Google',
        role: 'Backend Engineer',
        stage: 'Technical',
        previousQuestion: startRes.body.question,
        userAnswer: 'I would use a cache.',
        questionNumber: 2,
        totalQuestions: 5,
        topicFollowUpCount: 0,
        focusArea: 'Explain trade-offs',
      });
      expect(followRes.body.nextAction).toBe('follow_up');
      expect(followRes.body.followUpQuestion).toMatch(/trade-offs?|alternative|compare|latency|memory/i);

      const qaPairs = extractInterviewQaPairs([
        { role: 'interviewer', content: startRes.body.question },
        {
          role: 'candidate',
          turnId: 1,
          question: startRes.body.question,
          content: 'Redis cuts read latency dramatically, though it adds memory cost compared to Postgres.',
        },
        { role: 'feedback', turnId: 1, score: 72 },
      ]);
      const report = buildDeterministicInterviewReport({
        company: 'Google',
        role: 'Backend Engineer',
        stage: 'Technical',
        qaPairs,
        focusArea: 'Explain trade-offs',
      });
      expect(report.practiceFocus.skill).toBe('Explain trade-offs');
      expect(report.practiceFocus.answerExcerpt).toContain('Redis cuts read latency');
      expect(report.focusEvaluation.skill).toBe('Explain trade-offs');
      expect(report.focusEvaluation.explained.some((item) => /latency|memory/i.test(item))).toBe(true);
      expect(report.focusEvaluation.missed.length).toBeGreaterThan(0);
    });
  });
});
