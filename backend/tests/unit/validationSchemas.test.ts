import { describe, it, expect } from 'vitest';
import {
  createPeerRoomSchema,
  matchPeerRoomSchema,
  peerRoomParamSchema,
  createApiKeySchema,
  createWebhookSchema,
  createQuestionBankSchema,
  challengeSubmissionSchema,
  roadmapQuerySchema,
} from '../../schemas/requestSchemas.js';

describe('Universal Request Validation Schemas (Zod)', () => {
  describe('Peer Interview Schemas', () => {
    it('accepts valid create peer room payload and defaults language', () => {
      const result = createPeerRoomSchema.safeParse({ problemId: 'prob-123' });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.language).toBe('javascript');
        expect(result.data.problemId).toBe('prob-123');
      }
    });

    it('rejects unsupported language in create peer room', () => {
      expect(createPeerRoomSchema.safeParse({ language: 'cobol' }).success).toBe(false);
    });

    it('validates peer room code format (PREP-XXXX)', () => {
      expect(peerRoomParamSchema.safeParse({ roomCode: 'PREP-ABC123' }).success).toBe(true);
      expect(peerRoomParamSchema.safeParse({ roomCode: 'MALICIOUS--CODE' }).success).toBe(false);
    });

    it('validates peer match queue options', () => {
      const result = matchPeerRoomSchema.safeParse({
        role: 'Frontend Architect',
        skillLevel: 'advanced',
        preferredLanguage: 'typescript',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.skillLevel).toBe('advanced');
      }
    });
  });

  describe('Employer & API Platform Schemas', () => {
    it('validates API key creation with valid scopes', () => {
      const result = createApiKeySchema.safeParse({
        name: 'Production Analytics Bot',
        scopes: ['interviews:read', 'candidates:export'],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.scopes).toHaveLength(2);
      }
    });

    it('rejects API key creation with invalid scope or empty name', () => {
      expect(createApiKeySchema.safeParse({
        name: 'Test Key',
        scopes: ['admin:root_access'],
      }).success).toBe(false);

      expect(createApiKeySchema.safeParse({
        name: 'a',
      }).success).toBe(false);
    });

    it('validates webhook endpoint format', () => {
      expect(createWebhookSchema.safeParse({
        targetUrl: 'https://company.internal/api/webhooks',
        events: ['interview.completed'],
      }).success).toBe(true);

      expect(createWebhookSchema.safeParse({
        targetUrl: 'javascript:alert(1)',
      }).success).toBe(false);
    });

    it('validates structured corporate question banks', () => {
      expect(createQuestionBankSchema.safeParse({
        title: 'Senior Distributed Systems Track',
        companyName: 'Acme Corp',
        questions: [
          {
            question: 'Explain raft consensus algorithm log compaction.',
            difficulty: 'hard',
          },
        ],
      }).success).toBe(true);

      expect(createQuestionBankSchema.safeParse({
        title: 'Empty Track',
        questions: [],
      }).success).toBe(false);
    });
  });

  describe('Community Challenges & Roadmap Schemas', () => {
    it('validates challenge submission source code', () => {
      expect(challengeSubmissionSchema.safeParse({
        code: 'function twoSum(nums, target) { return []; }',
        language: 'javascript',
      }).success).toBe(true);

      expect(challengeSubmissionSchema.safeParse({
        code: '  ',
      }).success).toBe(false);
    });

    it('validates career roadmap query defaults', () => {
      const result = roadmapQuerySchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.targetRole).toBe('Full Stack Engineer');
        expect(result.data.experienceLevel).toBe('mid');
      }
    });
  });
});
