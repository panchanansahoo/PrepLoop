import rateLimit from 'express-rate-limit';
import { createDistributedRateLimitStore } from '../config/rateLimitStore.js';

const isDevOrLocal = (req) => process.env.NODE_ENV === 'development' || req.ip === '::1' || req.ip === '127.0.0.1' || req.ip === '::ffff:127.0.0.1';

const createStore = (name, windowMs) =>
  createDistributedRateLimitStore({ prefix: `rl:${name}:`, windowMs });

// Critical endpoints rate limiting
export const feedbackStreamLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { error: 'Too many streaming feedback requests. Please wait a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('feedback-stream', 60 * 1000),
});

export const aiEndpointsLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  message: { error: 'Too many AI requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('ai', 60 * 1000),
});

export const paymentEndpointsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Too many payment requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('payment', 60 * 1000),
});

export const jobsEndpointsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: 'Too many job requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('jobs', 60 * 1000),
});

export const adminEndpointsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 50,
  message: { error: 'Too many admin requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('admin', 60 * 1000),
});

export const customInterviewLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: { error: 'Too many interview requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('custom-interview', 60 * 1000),
});

export const customInterviewSubmissionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: { error: 'Too many submission attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('custom-interview-submit', 15 * 60 * 1000),
});

export const expensiveFeatureLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: { error: 'Too many expensive requests. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('expensive', 60 * 1000),
});

export const voiceTtsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { error: 'Too many voice synthesis requests. Please wait a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('voice-tts', 60 * 1000),
});

export const voiceSttLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyGenerator: (req) => req.user?.id || req.ip,
  message: { error: 'Too many transcription requests. Please wait a moment.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('voice-stt', 60 * 1000),
});

export const analyticsLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  message: { error: 'Too many analytics submissions. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: isDevOrLocal,
  store: createStore('analytics', 60 * 1000),
});

export { uploadEndpointsLimiter } from './uploadProtection.js';
