import express from 'express';
import { supabaseAdmin } from '../db/supabaseClient.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.ts';
import { LeaderboardService } from '../services/leaderboardService.ts';
import { WebhookDispatcher } from '../services/webhookDispatcher.ts';
import { applyCoinTransaction } from '../utils/coinTransactions.js';
import { buildTestWrapper, executeCode, parseTestResults } from '../utils/executeCode.js';
import { createLogger } from '../utils/structuredLogger.js';
import { validateRequest } from '../middleware/validation.js';
import { challengeSubmissionSchema } from '../schemas/requestSchemas.js';

const router = express.Router();
const logger = createLogger('community-challenges');
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUPPORTED_VERIFICATION_LANGUAGES = new Set(['javascript', 'typescript', 'python']);

function parseChallengeValue(raw) {
  if (typeof raw !== 'string') return raw;
  const trimmed = raw.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    return trimmed;
  }
}

function parseChallengeArgs(rawInput) {
  if (Array.isArray(rawInput)) return rawInput;
  if (typeof rawInput !== 'string') return [rawInput];
  const trimmed = rawInput.trim();
  try {
    const asArray = JSON.parse(`[${trimmed}]`);
    if (Array.isArray(asArray)) return asArray;
  } catch {
    // Fall back to single argument parsing below
  }
  const single = parseChallengeValue(trimmed);
  return Array.isArray(single) ? single : [single];
}

function normalizeChallengeTestCases(rawCases) {
  if (!Array.isArray(rawCases)) return [];
  return rawCases
    .filter((tc) => tc && (tc.output !== undefined || tc.expected !== undefined))
    .map((tc) => ({
      input: parseChallengeArgs(tc.input),
      output: tc.output !== undefined ? parseChallengeValue(tc.output) : parseChallengeValue(tc.expected),
    }));
}

function detectChallengeFunctionName(starterCode, userCode, language) {
  const sources = [starterCode, userCode].filter((s) => typeof s === 'string' && s.trim());
  for (const src of sources) {
    if (language === 'python') {
      const pyMatch = src.match(/def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/);
      if (pyMatch) return pyMatch[1];
    } else {
      const fnMatch = src.match(/function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(/);
      if (fnMatch) return fnMatch[1];
      const arrowMatch = src.match(/(?:const|let|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>/);
      if (arrowMatch) return arrowMatch[1];
    }
  }
  return 'solution';
}

function getIsoWeekAndYear(date = new Date()) {
  const utcDate = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const weekNumber = Math.ceil(((utcDate.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return { year: utcDate.getUTCFullYear(), weekNumber };
}

const DEFAULT_WEEKLY_CHALLENGES = [
  {
    id: 'c-easy-01',
    title: 'Valid Palindrome After at Most One Deletion',
    difficulty: 'easy',
    points: 10,
    description: 'Given a string s, return true if the s can be palindrome after deleting at most one character from it.',
    starter_code: {
      javascript: 'function validPalindrome(s) {\n  // Return true or false\n}',
      python: 'def validPalindrome(s: str) -> bool:\n    pass',
    },
    test_cases: [
      { input: 'aba', expected: 'true' },
      { input: 'abca', expected: 'true' },
      { input: 'abc', expected: 'false' },
    ],
  },
  {
    id: 'c-med-02',
    title: 'Subarray Sum Equals K with Negative Numbers',
    difficulty: 'medium',
    points: 25,
    description: 'Given an array of integers nums and an integer k, return the total number of continuous subarrays whose sum equals to k.',
    starter_code: {
      javascript: 'function subarraySum(nums, k) {\n  // Use prefix sum and hash map\n}',
      python: 'def subarraySum(nums: list[int], k: int) -> int:\n    pass',
    },
    test_cases: [
      { input: '[1,1,1], 2', expected: '2' },
      { input: '[1,2,3], 3', expected: '2' },
    ],
  },
  {
    id: 'c-hard-03',
    title: 'Shortest Subarray with Sum at Least K',
    difficulty: 'hard',
    points: 50,
    description: 'Given an integer array nums and an integer k, return the length of the shortest non-empty subarray with a sum of at least k.',
    starter_code: {
      javascript: 'function shortestSubarray(nums, k) {\n  // Monotonic queue O(N)\n}',
      python: 'def shortestSubarray(nums: list[int], k: int) -> int:\n    pass',
    },
    test_cases: [
      { input: '[1], 1', expected: '1' },
      { input: '[1,2], 4', expected: '-1' },
      { input: '[2,-1,2], 3', expected: '3' },
    ],
  },
];

/**
 * GET /api/community/challenges/current
 * Returns the active weekly challenges
 */
router.get('/current', optionalAuth, async (_req, res) => {
  try {
    const { data: challenges, error } = await supabaseAdmin
      .from('community_challenges')
      .select('*')
      .eq('is_active', true);

    if (error || !challenges || challenges.length === 0) {
      return res.json({
        success: true,
        challenges: DEFAULT_WEEKLY_CHALLENGES,
        source: 'default',
      });
    }

    return res.json({ success: true, challenges });
  } catch (err) {
    logger.error('Error fetching weekly challenges', { error: err.message });
    return res.json({ success: true, challenges: DEFAULT_WEEKLY_CHALLENGES });
  }
});

/**
 * POST /api/community/challenges/:challengeId/submit
 * Submits solution, verifies outcome, records points in leaderboard & coin wallet
 */
router.post('/:challengeId/submit', authenticateToken, validateRequest({ body: challengeSubmissionSchema }), async (req, res) => {
  try {
    const userId = req.user.id;
    const { challengeId } = req.params;
    const { code, language = 'javascript' } = req.body;
    const normalizedLanguage = String(language || 'javascript').trim().toLowerCase();

    if (!code || typeof code !== 'string') {
      return res.status(400).json({ error: 'Source code is required' });
    }

    if (!SUPPORTED_VERIFICATION_LANGUAGES.has(normalizedLanguage)) {
      return res.status(400).json({ error: 'Challenge verification supports javascript, typescript, and python' });
    }

    // Resolve challenge strictly from canonical registry or DB (never accept arbitrary fake IDs)
    const defaultMatch = DEFAULT_WEEKLY_CHALLENGES.find((c) => c.id === challengeId);
    let challengeRecord = null;

    if (defaultMatch) {
      challengeRecord = defaultMatch;
    } else if (UUID_REGEX.test(challengeId)) {
      const { data: dbChallenge, error: challengeErr } = await supabaseAdmin
        .from('community_challenges')
        .select('id, title, difficulty, points, starter_code, test_cases, is_active')
        .eq('id', challengeId)
        .maybeSingle();

      if (challengeErr) {
        logger.error('Failed to look up challenge', { challengeId, error: challengeErr.message });
        return res.status(500).json({ error: 'Failed to verify challenge' });
      }
      if (dbChallenge && dbChallenge.is_active !== false) {
        challengeRecord = dbChallenge;
      }
    }

    if (!challengeRecord) {
      return res.status(404).json({ error: 'Challenge not found' });
    }

    const points = Number(challengeRecord.points) || 25;
    const testCases = normalizeChallengeTestCases(challengeRecord.test_cases);
    if (testCases.length === 0) {
      return res.status(422).json({ error: 'Challenge has no verification test cases configured' });
    }

    // 1. Resolve canonical DB UUID for challenge_submissions dedup
    let dbChallengeId = UUID_REGEX.test(challengeId) ? challengeId : null;
    if (!dbChallengeId && defaultMatch) {
      const { data: existingChallenge } = await supabaseAdmin
        .from('community_challenges')
        .select('id')
        .eq('title', defaultMatch.title)
        .maybeSingle();

      if (existingChallenge?.id) {
        dbChallengeId = existingChallenge.id;
      } else {
        const { year, weekNumber } = getIsoWeekAndYear();
        const { data: seededChallenge, error: seedError } = await supabaseAdmin
          .from('community_challenges')
          .upsert(
            {
              year,
              week_number: weekNumber,
              title: defaultMatch.title,
              description: defaultMatch.description,
              difficulty: defaultMatch.difficulty,
              points: defaultMatch.points,
              starter_code: defaultMatch.starter_code,
              test_cases: defaultMatch.test_cases,
              is_active: true,
            },
            { onConflict: 'year,week_number,difficulty' }
          )
          .select('id')
          .maybeSingle();

        if (seedError || !seededChallenge?.id) {
          logger.error('Unable to resolve persistent challenge ID for submission dedup', {
            challengeId,
            error: seedError?.message,
          });
          return res.status(503).json({ error: 'Challenge persistence is temporarily unavailable' });
        }
        dbChallengeId = seededChallenge.id;
      }
    }

    // 2. Duplicate pre-check in submissions
    const { data: existingSub, error: existingSubError } = await supabaseAdmin
      .from('challenge_submissions')
      .select('id')
      .eq('challenge_id', dbChallengeId)
      .eq('user_id', userId)
      .maybeSingle();

    if (existingSubError) {
      logger.error('Failed to check duplicate challenge submission', { error: existingSubError.message });
      return res.status(500).json({ error: 'Failed to verify submission status' });
    }
    if (existingSub) {
      return res.status(409).json({ error: 'You have already submitted a solution for this challenge' });
    }

    // 3. Execute & verify submitted code against challenge test_cases server-side
    const starterForLang = challengeRecord.starter_code?.[normalizedLanguage] || challengeRecord.starter_code?.javascript || '';
    const fnName = detectChallengeFunctionName(starterForLang, code, normalizedLanguage);
    const wrappedCode = buildTestWrapper(code, normalizedLanguage, testCases, fnName, starterForLang);
    const execResult = await executeCode(wrappedCode, normalizedLanguage);
    const parsedResults = execResult?.success ? parseTestResults(execResult.output) : null;

    if (!execResult?.success || !Array.isArray(parsedResults) || parsedResults.length !== testCases.length) {
      return res.status(400).json({
        success: false,
        status: 'failed',
        error: execResult?.error || 'Code execution failed verification',
      });
    }

    const failedCase = parsedResults.find((r) => !r?.passed);
    if (failedCase) {
      const testsPassed = parsedResults.filter((r) => r?.passed).length;
      return res.status(400).json({
        success: false,
        status: 'wrong_answer',
        error: `Passed ${testsPassed}/${testCases.length} test cases`,
        testsPassed,
        totalTests: testCases.length,
        results: parsedResults,
      });
    }

    // 4. Persist submission row BEFORE awarding coins or leaderboard points
    const { error: insertError } = await supabaseAdmin.from('challenge_submissions').insert({
      challenge_id: dbChallengeId,
      user_id: userId,
      code,
      language: normalizedLanguage,
      status: 'passed',
      score_awarded: points,
    });

    if (insertError) {
      if (insertError.code === '23505') {
        return res.status(409).json({ error: 'You have already submitted a solution for this challenge' });
      }
      logger.error('Failed to insert challenge submission row', { error: insertError.message });
      return res.status(500).json({ error: 'Failed to record challenge submission' });
    }

    // 5. Reward coins atomically with idempotency referenceKey check
    const referenceKey = `challenge:${dbChallengeId}:${userId}`;
    const coinResult = await applyCoinTransaction({
      userId,
      amount: points,
      type: 'earn',
      description: 'Solved weekly community challenge',
      referenceKey,
    });

    if (coinResult?.handled && coinResult.applied === false) {
      return res.status(409).json({ error: 'You have already submitted a solution for this challenge' });
    }

    // 6. Update real-time Redis leaderboard ONLY AFTER dedup and DB persistence succeed
    const newWeeklyScore = await LeaderboardService.recordScore(userId, points);

    const userStanding = await LeaderboardService.getUserStanding(userId);

    // Dispatch webhook for challenge solved
    try {
      await WebhookDispatcher.dispatchEvent('challenge.solved', {
        challengeId,
        dbChallengeId,
        userId,
        points,
        language: normalizedLanguage,
        submittedAt: new Date().toISOString(),
      }, userId);
    } catch (webhookErr) {
      logger.warn('Failed to dispatch webhook event', { error: webhookErr.message });
    }

    logger.info('Challenge submission successful', { userId, challengeId, dbChallengeId, points, newWeeklyScore });
    return res.json({
      success: true,
      pointsAwarded: points,
      weeklyScore: newWeeklyScore,
      standing: userStanding,
    });
  } catch (err) {
    logger.error('Error submitting challenge', { error: err.message });
    return res.status(500).json({ error: 'Failed to process challenge submission' });
  }
});

/**
 * GET /api/community/challenges/leaderboard
 * Returns real-time weekly leaderboard + user standing
 */
router.get('/leaderboard', optionalAuth, async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 25, 100);
    const leaderboard = await LeaderboardService.getTopLeaderboard(limit);

    let userStanding = null;
    if (req.user?.id) {
      userStanding = await LeaderboardService.getUserStanding(req.user.id);
    }

    return res.json({
      success: true,
      leaderboard,
      userStanding,
    });
  } catch (err) {
    logger.error('Error fetching leaderboard', { error: err.message });
    return res.status(500).json({ error: 'Failed to fetch leaderboard' });
  }
});

export default router;

