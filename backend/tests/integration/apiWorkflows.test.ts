import { describe, it, expect } from 'vitest';
import { z } from 'zod';
import {
  interviewStartSchema,
  interviewRespondSchema,
  challengeSubmissionSchema,
  roadmapQuerySchema,
} from '../../schemas/requestSchemas.js';

describe('End-to-End API Contract & Workflow Schemas', () => {
  describe('Authentication Workflow Contract', () => {
    const candidateRegisterContract = z.object({
      name: z.string().trim().min(2).max(100),
      email: z.string().email(),
      password: z.string()
        .min(8)
        .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).+$/),
      confirmPassword: z.string().optional(),
    }).refine(
      (data) => data.confirmPassword === undefined || data.confirmPassword === data.password,
      { message: 'Passwords must match', path: ['confirmPassword'] }
    );

    it('validates registration contract accepts valid candidate credentials', () => {
      const validPayload = {
        name: 'Jane Doe',
        email: 'jane.doe@example.com',
        password: 'Password123!',
        confirmPassword: 'Password123!',
      };
      const result = candidateRegisterContract.safeParse(validPayload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.email).toBe('jane.doe@example.com');
      }
    });

    it('rejects passwords failing enterprise strength requirements', () => {
      const weakPayloads = [
        { name: 'Jane', email: 'jane@example.com', password: 'short' },
        { name: 'Jane', email: 'jane@example.com', password: 'nouppercaseornumber!' },
        { name: 'Jane', email: 'notanemail', password: 'Password123!' },
      ];

      for (const payload of weakPayloads) {
        expect(candidateRegisterContract.safeParse(payload).success).toBe(false);
      }
    });

    it('validates login response contract conforms to standard auth token shape', () => {
      const loginResponseSchema = z.object({
        token: z.string().min(1),
        user: z.object({
          id: z.string().min(1),
          email: z.string().email(),
          role: z.enum(['user', 'admin', 'moderator']),
          subscription_tier: z.enum(['free', 'pro', 'premium']).default('free'),
        }),
        csrfToken: z.string().optional(),
      });

      const mockResponse = {
        token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.testTokenPayload',
        user: {
          id: 'usr_1029384756',
          email: 'candidate@preploop.com',
          role: 'user',
          subscription_tier: 'pro',
        },
        csrfToken: 'csrf_mock_token_abc123',
      };

      expect(loginResponseSchema.safeParse(mockResponse).success).toBe(true);
    });
  });

  describe('Mock Interview Lifecycle Contract', () => {
    it('validates interview session initiation contract', () => {
      const validPayload = {
        interviewType: 'dsa',
        difficulty: 'medium',
        companyFocus: 'Google',
        interviewMode: 'full_realtime',
      };
      expect(interviewStartSchema.safeParse(validPayload).success).toBe(true);
    });

    it('validates interview message turn payload contract', () => {
      const messagePayload = {
        response: 'In my previous project, we optimized database queries using composite indexes.',
        interviewMode: 'full_realtime',
      };
      expect(interviewRespondSchema.safeParse(messagePayload).success).toBe(true);
    });

    it('enforces standardized evaluation scorecard completion response', () => {
      const evaluationSchema = z.object({
        interviewId: z.string().min(1),
        status: z.literal('completed'),
        overallScore: z.number().min(0).max(100),
        rubrics: z.object({
          technicalAccuracy: z.number().min(0).max(100),
          communication: z.number().min(0).max(100),
          problemSolving: z.number().min(0).max(100),
          confidenceAndPacing: z.number().min(0).max(100),
        }),
        feedback: z.object({
          strengths: z.array(z.string()).min(1),
          areasForImprovement: z.array(z.string()).min(1),
          actionPlan: z.string().min(1),
        }),
      });

      const mockEvaluation = {
        interviewId: 'inv_10293847',
        status: 'completed',
        overallScore: 84,
        rubrics: {
          technicalAccuracy: 88,
          communication: 82,
          problemSolving: 85,
          confidenceAndPacing: 81,
        },
        feedback: {
          strengths: ['Clear explanation of database indexing tradeoffs', 'Structured communication'],
          areasForImprovement: ['Elaborate further on cache invalidation strategies'],
          actionPlan: 'Review distributed caching patterns and Redis TTL mechanisms.',
        },
      };

      expect(evaluationSchema.safeParse(mockEvaluation).success).toBe(true);
    });
  });

  describe('DSA Code Execution & Submission Contract', () => {
    const codeRunContract = z.object({
      code: z.string().trim().min(1),
      language: z.enum(['javascript', 'python', 'java', 'cpp', 'typescript', 'go']).default('javascript'),
      customInput: z.string().optional(),
    });

    const codeSubmitContract = z.object({
      problemId: z.union([z.number().int(), z.string()]),
      code: z.string().trim().min(1),
      language: z.enum(['javascript', 'python', 'java', 'cpp', 'typescript', 'go']).default('javascript'),
    });

    it('validates code execution and submission payload schemas', () => {
      const runPayload = {
        code: 'function solve(arr) { return arr.sort(); }',
        language: 'javascript',
        customInput: '[3, 1, 2]',
      };
      expect(codeRunContract.safeParse(runPayload).success).toBe(true);

      const submitPayload = {
        problemId: 42,
        code: 'function twoSum(nums, target) { return [0, 1]; }',
        language: 'javascript',
      };
      expect(codeSubmitContract.safeParse(submitPayload).success).toBe(true);
    });

    it('validates submission result shape with status, metrics, and coin award', () => {
      const submissionResultSchema = z.object({
        status: z.enum(['Accepted', 'Wrong Answer', 'Time Limit Exceeded', 'Runtime Error']),
        runtimeMs: z.number().min(0),
        memoryKb: z.number().min(0),
        testsPassed: z.number().min(0),
        totalTests: z.number().min(1),
        coinsAwarded: z.number().min(0),
      });

      const mockResult = {
        status: 'Accepted',
        runtimeMs: 42,
        memoryKb: 15360,
        testsPassed: 15,
        totalTests: 15,
        coinsAwarded: 10,
      };

      expect(submissionResultSchema.safeParse(mockResult).success).toBe(true);
    });
  });

  describe('Gamification & Coin Ledger Contract', () => {
    const coinTransactionContract = z.object({
      amount: z.number().int().positive(),
      type: z.enum(['credit', 'debit']),
      reason: z.string().trim().min(3).max(100),
      referenceId: z.string().trim().optional(),
    });

    it('validates coin transaction payload with reference key idempotency', () => {
      const creditPayload = {
        amount: 50,
        type: 'credit',
        reason: 'daily_streak_reward',
        referenceId: 'streak_2026_11_02_usr_123',
      };
      expect(coinTransactionContract.safeParse(creditPayload).success).toBe(true);
    });

    it('rejects invalid transaction types or non-positive coin amounts', () => {
      const invalid = {
        amount: -10,
        type: 'invalid_type',
        reason: 'test',
      };
      expect(coinTransactionContract.safeParse(invalid).success).toBe(false);
    });
  });

  describe('Career Roadmap & Community Challenges Contract', () => {
    it('validates roadmap query parameter boundaries', () => {
      const query = {
        targetRole: 'Backend Engineer',
        experienceLevel: 'senior',
      };
      const result = roadmapQuerySchema.safeParse(query);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.experienceLevel).toBe('senior');
      }
    });

    it('validates community challenge submission constraints', () => {
      const submission = {
        code: 'const result = solveProblem(data);',
        language: 'javascript',
      };
      expect(challengeSubmissionSchema.safeParse(submission).success).toBe(true);
    });
  });
});
