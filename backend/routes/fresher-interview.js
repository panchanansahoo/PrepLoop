import express from 'express';
import crypto from 'crypto';
import { authenticateToken } from '../middleware/auth.ts';
import { getRedisClient } from '../config/redis.js';
import { getUpstashRedisClient } from '../config/upstashRedis.js';
import cacheManager from '../utils/cacheManager.js';
import { createLogger } from '../utils/structuredLogger.js';

const logger = createLogger('Fresher-Interview');

const router = express.Router();

const FIXED_INTRO_QUESTIONS = [
  "To begin with, could you introduce yourself and walk me through your background?",
  "Can you tell me about a project or achievement that you're most proud of, and why?",
  "Describe a time when you faced a difficult problem or challenge. How did you handle it?",
  "What programming languages do you know/use regularly?",
  "Have you used object-oriented design in a project?"
];

const HR_QUESTIONS = [
  "What attracted you to this role and to our company in particular?",
  "Tell me about a time you had to work closely with someone whose working style was very different from yours.",
  "How do you usually handle stress or pressure, for example during exams, deadlines, or multiple tasks?",
  "What are your key strengths, and how will they help you succeed in this role?",
  "What is one area you're actively trying to improve, and what are you doing about it?",
  "Imagine you are assigned to a technology or location you did not expect. How would you approach that situation?",
  "How do you motivate your team during difficult times?",
  "What are your salary expectations?",
  "Are you willing to work overtime/unsociable hours?",
  "What do you know about our company?",
  "Describe a time you failed. How did you handle it?",
  "Why should we hire you?",
  "Why do you want to join our company?",
  "Are you willing to relocate?",
  "Where do you see yourself in 5 years?",
  "What are your strengths/weaknesses?",
  "Can you handle tight deadlines?"
];

const OOP_QUESTIONS = [
  "Can you explain the main OOP concepts (encapsulation, inheritance, polymorphism, abstraction) with a simple example?",
  "What are the four pillars of OOP (encapsulation, inheritance, polymorphism, abstraction)? Explain with simple examples.",
  "What is a class and what is an object? Give a real world example.",
  "What is the difference between an abstract class and an interface?",
  "What is method overloading and method overriding? Give examples.",
  "What is encapsulation? How do access modifiers help achieve it?",
  "What is inheritance?",
  "Explain SOLID design principles",
  "Explain the four main OOP concepts (encapsulation, inheritance, polymorphism, abstraction) with simple examples in Python."
];

const DSA_QUESTIONS = [
  "Write a simple program to count vowels in a string",
  "Write a program to print the Fibonacci series up to n",
  "Write a program to check if a number is even or odd",
  "Reverse a string",
  "Check if string is palindrome",
  "Find factorial of a number",
  "Prime number check",
  "Find maximum/minimum in array"
];

const OTHER_TECHNICAL_QUESTIONS = [
  "What is the difference between an array and a linked list? When would you use each?",
  "What is the difference between a stack and a queue? Can you give a real life example of each?",
  "What are the different types of loops in your preferred programming language, and when do you use them?",
  "What is a primary key and a foreign key? Why are they important in a database design?",
  "What is normalization? Why do we use it in databases?",
  "What is the difference between process and thread? Can you give an example?",
  "Which SDLC models do you know? Can you briefly compare Waterfall and Agile?",
  "Can you explain what an HTTP request is and the difference between GET and POST?",
  "What is Agile methodology? Benefits & drawbacks",
  "Explain SQL vs NoSQL databases",
  "What are ACID properties?",
  "How would you optimize a slow SQL query?",
  "What is multithreading vs multiprocessing?",
  "What is a deadlock?",
  "What is Java? What are the main features of Java (platform independent, object oriented, etc.)?",
  "What is the difference between JDK, JRE, and JVM?",
  "Why is Java called platform independent?",
  "What is the purpose of the main method in Java?",
  "What is the difference between == and equals() when comparing strings in Java?",
  "What is a virtual function in C++/Java?",
  "What is Python, and what are some advantages of using it (interpreted, high level, portable, etc.)?",
  "What are the basic data types in Python (int, float, string, list, tuple, dict, set)? Give a small example of each.",
  "What is the difference between a list and a tuple in Python?",
  "What is the difference between a list and a dictionary? When would you use a dictionary?",
  "What is the difference between == and is in Python?",
  "What is a function in Python? How do you define and call a function?",
  "What is the difference between local and global variables in Python?"
];

export const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
export const COMPLETED_SESSION_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const MAX_SESSIONS = 500;
export const FRESHER_SESSION_TTL_SEC = 2 * 60 * 60; // 7200 seconds
export const FRESHER_COMPLETED_TTL_SEC = 15 * 60; // 900 seconds
export const FRESHER_CACHE_PREFIX = 'fresher_session:';

export const sessions = new Map();

/**
 * Remove stale or expired sessions from in-process memory map
 */
export const cleanupStaleSessions = () => {
  const now = Date.now();
  for (const [id, session] of sessions.entries()) {
    const isCompleted = session.phase === 'complete';
    const expired = isCompleted
      ? (session.completedAtMs && now - session.completedAtMs > COMPLETED_SESSION_TTL_MS)
      : (session.lastAccessedAt && now - session.lastAccessedAt > SESSION_TTL_MS);
    if (expired) {
      sessions.delete(id);
    }
  }
};

/**
 * Safe periodic and on-demand cleanup for stale sessions
 */
export const cleanupStaleSessionsAsync = async () => {
  try {
    cleanupStaleSessions();
    await Promise.resolve();
  } catch (err) {
    logger.warn('Failed to clean up stale sessions', { error: err.message });
  }
};

/**
 * Periodic cleanup timer (unref'd to prevent keeping Node process open)
 */
const cleanupInterval = setInterval(cleanupStaleSessions, 5 * 60 * 1000);
cleanupInterval.unref();

/**
 * Safe retrieval, LRU recency update, and TTL check for a session in local memory
 */
export const getActiveSession = (sessionId) => {
  if (!sessionId || !sessions.has(sessionId)) {
    return null;
  }
  const session = sessions.get(sessionId);
  const now = Date.now();

  const isCompleted = session.phase === 'complete';
  const expired = isCompleted
    ? (session.completedAtMs && now - session.completedAtMs > COMPLETED_SESSION_TTL_MS)
    : (session.lastAccessedAt && now - session.lastAccessedAt > SESSION_TTL_MS);

  if (expired) {
    sessions.delete(sessionId);
    return null;
  }

  // Update recency and move to end of Map for LRU ordering
  session.lastAccessedAt = now;
  sessions.delete(sessionId);
  sessions.set(sessionId, session);
  return session;
};

/**
 * Store a new session with capacity-bound LRU eviction in local memory
 */
export const storeSession = (sessionId, sessionData) => {
  cleanupStaleSessions();
  if (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) {
      sessions.delete(oldestKey);
    }
  }
  sessionData.lastAccessedAt = sessionData.lastAccessedAt || Date.now();
  sessions.set(sessionId, sessionData);
};

/**
 * Persist session to distributed Redis with explicit TTL (7200s active, 900s completed),
 * synchronizing to local memory Map as a resilient fallback.
 */
export async function persistSession(sessionId, sessionData) {
  if (!sessionId || !sessionData) return;

  // 1. Always update local memory Map fallback first
  sessionData.lastAccessedAt = sessionData.lastAccessedAt || Date.now();
  storeSession(sessionId, sessionData);

  const ttlSec = sessionData.phase === 'complete' ? FRESHER_COMPLETED_TTL_SEC : FRESHER_SESSION_TTL_SEC;
  const fullKey = `${FRESHER_CACHE_PREFIX}${sessionId}`;
  const serialized = JSON.stringify(sessionData);

  // 2. Try Node-Redis client (backend/config/redis.js)
  try {
    const redis = getRedisClient();
    if (redis && (redis.isOpen || redis.isReady)) {
      await redis.set(fullKey, serialized, { EX: ttlSec });
      return;
    }
  } catch (err) {
    logger.warn('Node-Redis persistSession failed, trying fallbacks', { error: err.message, sessionId });
  }

  // 3. Try Upstash Redis client (backend/config/upstashRedis.js)
  try {
    const upstash = getUpstashRedisClient();
    if (upstash) {
      await upstash.set(fullKey, serialized, { ex: ttlSec });
      return;
    }
  } catch (err) {
    logger.warn('Upstash persistSession failed, trying cacheManager fallback', { error: err.message, sessionId });
  }

  // 4. Try cacheManager if available
  try {
    if (cacheManager?.isConnected) {
      await cacheManager.set(fullKey, sessionData, ttlSec);
      return;
    }
  } catch (err) {
    logger.warn('CacheManager persistSession failed, local fallback active', { error: err.message, sessionId });
  }
}

/**
 * Helper to validate expiration, update recency, and sync remote session into local cache
 */
function parseAndValidateSession(data, sessionId) {
  if (!data) return null;
  const session = typeof data === 'string' ? JSON.parse(data) : data;
  if (!session || typeof session !== 'object') return null;

  const now = Date.now();
  const isCompleted = session.phase === 'complete';
  const expired = isCompleted
    ? (session.completedAtMs && now - session.completedAtMs > COMPLETED_SESSION_TTL_MS)
    : (session.lastAccessedAt && now - session.lastAccessedAt > SESSION_TTL_MS);

  if (expired) {
    sessions.delete(sessionId);
    return null;
  }

  session.lastAccessedAt = now;
  storeSession(sessionId, session);
  return session;
}

/**
 * Load session from distributed Redis, refreshing recency,
 * with graceful fallback to local memory Map if Redis is unconfigured, unreachable, or throws.
 */
export async function loadSessionAsync(sessionId) {
  if (!sessionId || typeof sessionId !== 'string') return null;

  const fullKey = `${FRESHER_CACHE_PREFIX}${sessionId}`;

  // 1. Try Node-Redis client (backend/config/redis.js)
  try {
    const redis = getRedisClient();
    if (redis && (redis.isOpen || redis.isReady)) {
      const remoteData = await redis.get(fullKey);
      if (remoteData) {
        const session = parseAndValidateSession(remoteData, sessionId);
        if (!session) {
          await redis.del(fullKey).catch((err) => {
            logger.debug('Failed to delete invalid session from Node-Redis', { sessionId, error: err?.message });
          });
          return null;
        }
        return session;
      }
    }
  } catch (err) {
    logger.warn('Node-Redis loadSessionAsync failed, trying fallbacks', { error: err.message, sessionId });
  }

  // 2. Try Upstash Redis client (backend/config/upstashRedis.js)
  try {
    const upstash = getUpstashRedisClient();
    if (upstash) {
      const remoteData = await upstash.get(fullKey);
      if (remoteData) {
        const session = parseAndValidateSession(remoteData, sessionId);
        if (!session) {
          await upstash.del(fullKey).catch((err) => {
            logger.debug('Failed to delete invalid session from Upstash', { sessionId, error: err?.message });
          });
          return null;
        }
        return session;
      }
    }
  } catch (err) {
    logger.warn('Upstash loadSessionAsync failed, trying cacheManager fallback', { error: err.message, sessionId });
  }

  // 3. Try cacheManager if available
  try {
    if (cacheManager?.isConnected) {
      const remoteData = await cacheManager.get(fullKey);
      if (remoteData) {
        const session = parseAndValidateSession(remoteData, sessionId);
        if (!session) {
          await cacheManager.delete(fullKey).catch((err) => {
            logger.debug('Failed to delete invalid session from cacheManager', { sessionId, error: err?.message });
          });
          return null;
        }
        return session;
      }
    }
  } catch (err) {
    logger.warn('CacheManager loadSessionAsync failed, falling back to local memory', { error: err.message, sessionId });
  }

  // 4. Graceful In-Memory Fallback
  return getActiveSession(sessionId);
}

/**
 * Delete session from distributed Redis and local memory Map
 */
export async function deleteSessionAsync(sessionId) {
  if (!sessionId) return;
  sessions.delete(sessionId);

  const fullKey = `${FRESHER_CACHE_PREFIX}${sessionId}`;

  // 1. Delete from Node-Redis client
  try {
    const redis = getRedisClient();
    if (redis && (redis.isOpen || redis.isReady)) {
      await redis.del(fullKey);
    }
  } catch (err) {
    logger.warn('Node-Redis deleteSessionAsync failed', { error: err.message, sessionId });
  }

  // 2. Delete from Upstash Redis client
  try {
    const upstash = getUpstashRedisClient();
    if (upstash) {
      await upstash.del(fullKey);
    }
  } catch (err) {
    logger.warn('Upstash deleteSessionAsync failed', { error: err.message, sessionId });
  }

  // 3. Delete from cacheManager
  try {
    if (cacheManager?.isConnected) {
      await cacheManager.delete(fullKey);
    }
  } catch (err) {
    logger.warn('CacheManager deleteSessionAsync failed', { error: err.message, sessionId });
  }
}

router.post('/start', authenticateToken, async (req, res) => {
  try {
    const { interviewerName, role, company, roundName, roundType } = req.body;

    if (!roundType || !['hr', 'technical'].includes(roundType)) {
      return res.status(400).json({ error: 'roundType must be either "hr" or "technical"' });
    }

    const sessionId = `${req.user.id}-${Date.now()}`;
    
    await persistSession(sessionId, {
      userId: req.user.id,
      interviewerName: interviewerName || "NAME",
      role: role || "role with company",
      company: company || "our organisation",
      roundName: roundName || "round name",
      roundType,
      phase: 'intro',
      currentQuestionIndex: 0,
      askedQuestions: [FIXED_INTRO_QUESTIONS[0]],
      responses: [],
      startedAt: new Date().toISOString(),
      createdAtMs: Date.now(),
      lastAccessedAt: Date.now()
    });

    const greeting = `Good afternoon, my name is ${interviewerName || "NAME"}, I work as an ${role || "role with company"}, and I'll be conducting your ${roundName || "round name"} discussion today. We'll mainly talk about your background, your interests, and see how you fit with our organisation.`;

    res.json({
      sessionId,
      greeting,
      firstQuestion: FIXED_INTRO_QUESTIONS[0],
      phase: 'intro',
      questionNumber: 1,
      totalQuestions: 5
    });
  } catch (error) {
    logger.error('Error starting fresher interview:', { error: error.message });
    res.status(500).json({ error: 'Failed to start interview' });
  }
});

router.post('/answer', authenticateToken, async (req, res) => {
  try {
    const { sessionId, answer } = req.body;

    const session = await loadSessionAsync(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    if (!answer || typeof answer !== 'string' || !answer.trim()) {
      return res.status(400).json({ error: 'Answer must be a non-empty string' });
    }

    if (session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    session.responses.push({
      question: session.askedQuestions[session.askedQuestions.length - 1],
      answer,
      timestamp: new Date().toISOString()
    });

    session.currentQuestionIndex++;

    // Phase 1: Intro (5 fixed questions)
    if (session.phase === 'intro' && session.currentQuestionIndex < 5) {
      const nextQuestion = FIXED_INTRO_QUESTIONS[session.currentQuestionIndex];
      session.askedQuestions.push(nextQuestion);
      await persistSession(sessionId, session);
      
      return res.json({
        nextQuestion,
        phase: 'intro',
        questionNumber: session.currentQuestionIndex + 1,
        totalQuestions: 5
      });
    }

    // Transition from intro to selected round
    if (session.phase === 'intro' && session.currentQuestionIndex === 5) {
      if (session.roundType === 'hr') {
        session.phase = 'hr';
        const randomHR = HR_QUESTIONS[crypto.randomInt(HR_QUESTIONS.length)];
        session.askedQuestions.push(randomHR);
        await persistSession(sessionId, session);
        
        return res.json({
          nextQuestion: randomHR,
          phase: 'hr',
          questionNumber: 6,
          message: 'Moving to HR round questions'
        });
      } else {
        session.phase = 'technical';
        session.techCount = { dsa: 0, oop: 0, other: 0 };
        const dsaQ = DSA_QUESTIONS[crypto.randomInt(DSA_QUESTIONS.length)];
        session.askedQuestions.push(dsaQ);
        session.techCount.dsa = 1;
        await persistSession(sessionId, session);
        
        return res.json({
          nextQuestion: dsaQ,
          phase: 'technical',
          questionNumber: 6,
          category: 'dsa',
          message: 'Moving to technical round questions'
        });
      }
    }

    // Phase 2: HR Round
    if (session.phase === 'hr') {
      const availableHR = HR_QUESTIONS.filter(q => !session.askedQuestions.includes(q));
      
      if (availableHR.length > 0) {
        const randomHR = availableHR[crypto.randomInt(availableHR.length)];
        session.askedQuestions.push(randomHR);
        await persistSession(sessionId, session);
        
        return res.json({
          nextQuestion: randomHR,
          phase: 'hr',
          questionNumber: session.askedQuestions.length
        });
      } else {
        session.phase = 'complete';
        session.completedAt = new Date().toISOString();
        session.completedAtMs = Date.now();
        await persistSession(sessionId, session);
        
        return res.json({
          complete: true,
          message: 'Interview completed successfully',
          summary: {
            totalQuestions: session.askedQuestions.length,
            roundType: 'hr'
          }
        });
      }
    }

    // Phase 3: Technical Round (1 DSA + 2 OOP + 3 random technical)
    if (session.phase === 'technical') {
      // Need 2 OOP questions
      if (session.techCount.oop < 2) {
        const availableOOP = OOP_QUESTIONS.filter(q => !session.askedQuestions.includes(q));
        const oopQ = availableOOP[crypto.randomInt(availableOOP.length)];
        session.askedQuestions.push(oopQ);
        session.techCount.oop++;
        await persistSession(sessionId, session);
        
        return res.json({
          nextQuestion: oopQ,
          phase: 'technical',
          category: 'oop',
          questionNumber: session.askedQuestions.length
        });
      }
      
      // Need 3 more random technical questions
      if (session.techCount.other < 3) {
        const availableTech = OTHER_TECHNICAL_QUESTIONS.filter(q => !session.askedQuestions.includes(q));
        const techQ = availableTech[crypto.randomInt(availableTech.length)];
        session.askedQuestions.push(techQ);
        session.techCount.other++;
        await persistSession(sessionId, session);
        
        return res.json({
          nextQuestion: techQ,
          phase: 'technical',
          category: 'other',
          questionNumber: session.askedQuestions.length
        });
      }
      
      // All technical questions done
      session.phase = 'complete';
      session.completedAt = new Date().toISOString();
      session.completedAtMs = Date.now();
      await persistSession(sessionId, session);
      
      return res.json({
        complete: true,
        message: 'Interview completed successfully',
        summary: {
          totalQuestions: session.askedQuestions.length,
          roundType: 'technical',
          technical: {
            dsa: session.techCount.dsa,
            oop: session.techCount.oop,
            other: session.techCount.other
          }
        }
      });
    }

    res.status(400).json({ error: 'Invalid phase' });
  } catch (error) {
    logger.error('Error processing answer:', { error: error.message });
    res.status(500).json({ error: 'Failed to process answer' });
  }
});

router.get('/session/:sessionId', authenticateToken, async (req, res) => {
  try {
    const { sessionId } = req.params;

    const session = await loadSessionAsync(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }

    if (session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    res.json({
      session: {
        phase: session.phase,
        currentQuestionIndex: session.currentQuestionIndex,
        totalResponses: session.responses.length,
        startedAt: session.startedAt,
        completedAt: session.completedAt
      }
    });
  } catch (error) {
    logger.error('Error fetching session:', { error: error.message });
    res.status(500).json({ error: 'Failed to fetch session' });
  }
});

router.delete('/session/:sessionId', authenticateToken, async (req, res) => {
  try {
    const { sessionId } = req.params;
    const session = await loadSessionAsync(sessionId);
    if (!session) {
      return res.status(404).json({ error: 'Session not found' });
    }
    if (session.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized' });
    }
    await deleteSessionAsync(sessionId);
    res.json({ success: true, message: 'Session deleted successfully' });
  } catch (error) {
    logger.error('Error deleting session:', { error: error.message });
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

export default router;
