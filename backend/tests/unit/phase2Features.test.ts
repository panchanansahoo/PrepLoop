import { describe, expect, it } from 'vitest';
import { computeSm2NextReview } from '../../services/spacedRepetitionService.ts';
import { PrepSheetSchema } from '@preploop/contracts/jobs';

describe('Phase 2 Features — SM-2 Spaced Repetition & Resume-JD Gap Analysis', () => {
  describe('F2-1: computeSm2NextReview (SM-2)', () => {
    const fixedNow = new Date('2026-11-12T00:00:00.000Z');

    it('progresses intervals 1 -> 6 -> round(6 * EF) on quality >= 4', () => {
      const r1 = computeSm2NextReview({ quality: 5, repetitions: 0, intervalDays: 1, easeFactor: 2.5, now: fixedNow });
      expect(r1.repetitions).toBe(1);
      expect(r1.intervalDays).toBe(1);
      expect(r1.easeFactor).toBe(2.6);
      expect(r1.nextReviewAt).toBe('2026-11-13T00:00:00.000Z');

      const r2 = computeSm2NextReview({ quality: 5, repetitions: r1.repetitions, intervalDays: r1.intervalDays, easeFactor: r1.easeFactor, now: fixedNow });
      expect(r2.repetitions).toBe(2);
      expect(r2.intervalDays).toBe(6);
      expect(r2.nextReviewAt).toBe('2026-11-18T00:00:00.000Z');

      const r3 = computeSm2NextReview({ quality: 4, repetitions: r2.repetitions, intervalDays: r2.intervalDays, easeFactor: r2.easeFactor, now: fixedNow });
      expect(r3.repetitions).toBe(3);
      expect(r3.intervalDays).toBe(Math.round(6 * r3.easeFactor));
    });

    it('resets repetitions to 0 and interval to 1 when quality < 3', () => {
      const reset = computeSm2NextReview({ quality: 2, repetitions: 4, intervalDays: 21, easeFactor: 2.4, now: fixedNow });
      expect(reset.repetitions).toBe(0);
      expect(reset.intervalDays).toBe(1);
      expect(reset.easeFactor).toBeGreaterThanOrEqual(1.3);
    });

    it('enforces easeFactor floor of 1.3 even after repeated blackouts', () => {
      let ef = 1.4;
      for (let i = 0; i < 5; i++) {
        ef = computeSm2NextReview({ quality: 0, easeFactor: ef, now: fixedNow }).easeFactor;
      }
      expect(ef).toBe(1.3);
    });
  });

  describe('F2-2: deterministic coverage contract', () => {
    const sheet = {
      analysisId: '018f5f0b-b461-7c05-b8ce-cda48a119f78', jobTitle: 'Full Stack Engineer',
      createdAt: '2026-01-01T00:00:00Z', matchedSkills: ['React', 'TypeScript', 'Node.js'],
      missingSkills: ['Docker', 'Kubernetes', 'AWS'], matchScore: 50,
      talkingPoints: ['Explain project impact'],
      practiceQuestions: [{ question: 'How would you deploy?', hint: 'Start small.', sample_answer: 'Use a staged rollout.' }],
    };
    it('requires the exact score for 3 of 6', () => {
      expect(PrepSheetSchema.parse(sheet).matchScore).toBe(50);
      expect(PrepSheetSchema.safeParse({ ...sheet, matchScore: 51 }).success).toBe(false);
    });
    it('separates no known requirements from zero matches', () => {
      const empty = { ...sheet, matchedSkills: [], missingSkills: [], matchScore: null };
      expect(PrepSheetSchema.parse(empty).matchScore).toBeNull();
      expect(PrepSheetSchema.safeParse({ ...empty, matchScore: 0 }).success).toBe(false);
      expect(PrepSheetSchema.parse({ ...sheet, matchedSkills: [], matchScore: 0 }).matchScore).toBe(0);
      expect(PrepSheetSchema.safeParse({ ...sheet, practiceQuestions: ['question only'] }).success).toBe(false);
    });
  });
});
