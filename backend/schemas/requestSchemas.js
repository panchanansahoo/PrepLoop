import { z } from 'zod';

const SUPPORTED_LANGUAGES = ['javascript', 'python', 'java', 'cpp', 'typescript', 'go'];
const DIFFICULTY_LEVELS = ['easy', 'medium', 'hard'];
const INTERVIEW_TYPES = ['dsa', 'system_design', 'behavioral', 'mixed'];
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const httpUrlSchema = z.string().refine((val) => {
  try {
    const parsed = new URL(val);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}, { message: 'Must be a valid http or https URL' });

/**
 * Peer Interview Schemas
 */
export const createPeerRoomSchema = z.object({
  problemId: z.union([z.string(), z.number()]).nullable().optional(),
  language: z.enum(SUPPORTED_LANGUAGES).default('javascript'),
});

export const matchPeerRoomSchema = z.object({
  role: z.string().max(100).default('Software Engineer'),
  skillLevel: z.enum(['beginner', 'intermediate', 'advanced']).default('intermediate'),
  topic: z.string().max(100).default('Data Structures & Algorithms'),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default('javascript'),
});

export const peerRoomParamSchema = z.object({
  roomCode: z.string().trim().regex(/^PREP-[A-Z0-9]+$/i, 'Invalid room code format'),
});

/**
 * Employer & Platform API Schemas
 */
export const createApiKeySchema = z.object({
  name: z.string().trim().min(3).max(100),
  scopes: z.array(
    z.enum(['interviews:read', 'interviews:write', 'candidates:read', 'candidates:export', 'reports:read'])
  ).min(1).default(['interviews:read']),
});

export const createWebhookSchema = z.object({
  targetUrl: httpUrlSchema,
  events: z.array(
    z.enum(['interview.completed', 'candidate.scored', 'challenge.solved'])
  ).min(1).default(['interview.completed']),
  secret: z.string().min(8).max(128).optional(),
});

export const createQuestionBankSchema = z.object({
  title: z.string().trim().min(3).max(150),
  companyName: z.string().trim().max(100).default('Enterprise Partner'),
  role: z.string().trim().max(100).default('Software Engineer'),
  questions: z.array(
    z.object({
      id: z.string().optional(),
      question: z.string().min(1),
      difficulty: z.enum(DIFFICULTY_LEVELS).default('medium'),
      category: z.string().default('Technical'),
      rubric: z.record(z.string(), z.any()).optional(),
    })
  ).min(1),
});

/**
 * Community Challenges Schemas
 */
export const challengeSubmissionSchema = z.object({
  code: z.string().trim().min(5).max(50000),
  language: z.enum(SUPPORTED_LANGUAGES).default('javascript'),
});

/**
 * Career Roadmap Query Schemas
 */
export const roadmapQuerySchema = z.object({
  targetRole: z.string().trim().max(100).default('Full Stack Engineer'),
  experienceLevel: z.enum(['junior', 'mid', 'senior', 'lead']).default('mid'),
});

/**
 * AI Features & Interview Simulator Schemas
 */
export const codeReviewSchema = z.object({
  problemId: z.coerce.number().int(),
  code: z.string().trim().min(1),
  language: z.string().trim().default('javascript'),
});

export const reviewIdParamSchema = z.object({
  reviewId: z.string().regex(UUID_REGEX, 'Invalid reviewId UUID'),
});

export const problemIdParamSchema = z.object({
  problemId: z.coerce.number().int(),
});

export const interviewSessionParamSchema = z.object({
  sessionId: z.string().regex(UUID_REGEX, 'Invalid sessionId UUID'),
});

export const groundingTestSchema = z.object({
  company: z.string().trim().optional(),
  role: z.string().trim().optional(),
  difficulty: z.enum(DIFFICULTY_LEVELS).default('medium'),
  stage: z.string().trim().default('technical'),
  interviewType: z.enum(INTERVIEW_TYPES).default('dsa'),
  missingAreas: z.array(z.string()).default([]),
  resumeContext: z.record(z.string(), z.any()).default({}),
  limit: z.coerce.number().int().min(1).max(8).default(5),
});

export const interviewStartSchema = z.object({
  interviewType: z.enum(INTERVIEW_TYPES),
  difficulty: z.enum(DIFFICULTY_LEVELS).default('medium'),
  companyFocus: z.string().trim().nullable().optional(),
  interviewMode: z.literal('full_realtime').default('full_realtime'),
  totalQuestions: z.coerce.number().int().min(3).max(30).nullable().optional(),
});

export const interviewRespondSchema = z.object({
  response: z.string().trim().min(1),
  interviewMode: z.literal('full_realtime').default('full_realtime'),
});
