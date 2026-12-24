import { describe, it, expect } from 'vitest';
import {
  getFresherTopic,
  handleFresherHRFollowUp,
  handleFresherTechnicalFollowUp,
  handleScriptedFollowUp,
  handleFresherScriptedFollowUp,
} from '../../routes/company-interview/fresherFlow.js';

const withRuntime = (payload) => ({ ...payload, runtime: 'test' });

describe('fresherFlow extracted handlers', () => {
  it('maps fresher topic numbers cleanly', () => {
    expect(getFresherTopic(2)).toContain('Resume');
    expect(getFresherTopic(6)).toContain('SQL');
    expect(getFresherTopic(99)).toBe('Technical Deep Dive');
  });

  it('handles fresher HR wrap-up (Q12) and closing (Q13)', async () => {
    const q12 = await handleFresherHRFollowUp({
      qNum: 12,
      userAnswer: 'I enjoy collaborating closely with product teams.',
      withRuntime,
    });
    expect(q12.complete).toBe(false);
    expect(q12.followUpQuestion).toMatch(/questions for me/i);
    expect(q12.questionSource).toBe('fresher-hr-dynamic');

    const q13 = await handleFresherHRFollowUp({
      qNum: 13,
      userAnswer: 'No, thank you!',
      withRuntime,
    });
    expect(q13.complete).toBe(true);
    expect(q13.closingRemark).toBeTruthy();
  });

  it('handles fresher technical wrap-up (Q12) and completion (>13)', async () => {
    const q12 = await handleFresherTechnicalFollowUp({
      qNum: 12,
      userAnswer: 'REST uses stateless HTTP methods.',
      withRuntime,
    });
    expect(q12.complete).toBe(false);
    expect(q12.questionSource).toBe('fresher-technical-hybrid');

    const done = await handleFresherTechnicalFollowUp({
      qNum: 14,
      userAnswer: 'No questions.',
      withRuntime,
    });
    expect(done.complete).toBe(true);
    expect(done.closingRemark).toBeTruthy();
  });

  it('handles static scripted interviews through completion', () => {
    const mid = handleScriptedFollowUp({
      stage: 'HR',
      staticQuestions: ['Q1', 'Q2'],
      safeQuestionNumber: 2,
      withRuntime,
    });
    expect(mid.complete).toBe(false);
    expect(mid.followUpQuestion).toMatch(/attracted you to this role/i);

    const end = handleScriptedFollowUp({
      stage: 'HR',
      staticQuestions: ['Q1', 'Q2'],
      safeQuestionNumber: 3,
      withRuntime,
    });
    expect(end.complete).toBe(true);
    expect(end.nextAction).toBe('complete');
  });

  it('loops on last question in fresher scripted mode until explicit no', async () => {
    const loop = await handleFresherScriptedFollowUp({
      userAnswer: 'What does the onboarding process look like?',
      stage: 'HR',
      company: 'Acme',
      safeQuestionNumber: 13,
      effectiveTotalQuestions: 13,
      isLastQuestion: true,
      withRuntime,
    });
    expect(loop.complete).toBe(false);
    expect(loop.followUpQuestion).toMatch(/any other questions/i);

    const closed = await handleFresherScriptedFollowUp({
      userAnswer: 'No, nothing else. Thank you!',
      stage: 'HR',
      company: 'Acme',
      safeQuestionNumber: 13,
      effectiveTotalQuestions: 13,
      isLastQuestion: true,
      withRuntime,
    });
    expect(closed.complete).toBe(true);
    expect(closed.closingRemark).toBeTruthy();
  });
});
