import { describe, it, expect } from 'vitest';
import {
  FALLBACK_REACTIONS,
  STAGE_FALLBACK_QUESTIONS,
  TECHNICAL_FALLBACK_QUESTIONS_FRESHER,
  TECHNICAL_FALLBACK_QUESTIONS_EXPERIENCED,
  pickStageFallbackQuestion,
  pickCatchFallbackFollowUp,
} from '../../routes/company-interview/fallbackQuestions.js';

describe('fallbackQuestions helpers', () => {
  it('provides reactions and rotates stage fallback questions deterministically', () => {
    expect(FALLBACK_REACTIONS.length).toBeGreaterThan(0);
    expect(pickStageFallbackQuestion('Technical', 1)).toBe(STAGE_FALLBACK_QUESTIONS.Technical[0]);
    expect(pickStageFallbackQuestion('Technical', 9)).toBe(STAGE_FALLBACK_QUESTIONS.Technical[0]);
    expect(pickStageFallbackQuestion('UnknownStage', 2)).toBe(STAGE_FALLBACK_QUESTIONS.Technical[1]);
  });

  it('distinguishes fresher vs experienced technical catch fallbacks', () => {
    expect(pickCatchFallbackFollowUp('Technical', 'fresher', 1)).toBe(
      TECHNICAL_FALLBACK_QUESTIONS_FRESHER[0]
    );
    expect(pickCatchFallbackFollowUp('Technical', 'experienced', 1)).toBe(
      TECHNICAL_FALLBACK_QUESTIONS_EXPERIENCED[0]
    );
    expect(pickCatchFallbackFollowUp('System Design', 'experienced', 1)).toMatch(/10x the traffic/i);
  });
});
