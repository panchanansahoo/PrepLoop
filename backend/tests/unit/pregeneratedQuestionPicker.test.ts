import { describe, it, expect } from 'vitest';
import {
  getBankQuestions,
  mapRoleToBankKey,
  pickPregeneratedAnchorQuestion,
} from '../../services/pregeneratedQuestionPicker.js';

describe('pregeneratedQuestionPicker', () => {
  it('loads all 100 curated role questions from JSON bank', () => {
    expect(getBankQuestions().length).toBe(100);
  });

  it('maps roles and stages to the right question bank key', () => {
    expect(mapRoleToBankKey('AI Engineer', 'Technical')).toBe('ai-engineer');
    expect(mapRoleToBankKey('ML Engineer', 'Technical')).toBe('ai-engineer');
    expect(mapRoleToBankKey('Frontend Developer', 'Technical')).toBe('frontend');
    expect(mapRoleToBankKey('Backend Developer', 'Technical')).toBe('backend');
    expect(mapRoleToBankKey('Data Scientist', 'Technical')).toBe('data-science');
    expect(mapRoleToBankKey('Data Analyst', 'Technical')).toBe('data-analytics');
    expect(mapRoleToBankKey('DevOps Engineer', 'Technical')).toBe('devops-cloud');
    expect(mapRoleToBankKey('Software Engineer', 'System Design')).toBe('system-design');
    expect(mapRoleToBankKey('Software Engineer', 'Behavioral')).toBe('behavioral-hr');
    expect(mapRoleToBankKey('Software Engineer', 'HR')).toBe('behavioral-hr');
  });

  it('picks unseen role-matched questions without repeating asked ones', () => {
    const q1 = pickPregeneratedAnchorQuestion({
      role: 'Backend Developer',
      stage: 'Technical',
      difficulty: 'medium',
      askedQuestions: [],
      seed: 0,
    });
    expect(q1).not.toBeNull();
    expect(q1.role).toBe('backend');

    const q2 = pickPregeneratedAnchorQuestion({
      role: 'Backend Developer',
      stage: 'Technical',
      difficulty: 'medium',
      askedQuestions: [q1.text],
      seed: 0,
    });
    expect(q2).not.toBeNull();
    expect(q2.id).not.toBe(q1.id);
  });

  it('returns null when every question for a role has already been asked', () => {
    const allDo = getBankQuestions().filter((q) => q.role === 'devops-cloud').map((q) => q.text);
    const next = pickPregeneratedAnchorQuestion({
      role: 'DevOps Engineer',
      stage: 'Technical',
      askedQuestions: allDo,
    });
    expect(next).toBeNull();
  });
});
