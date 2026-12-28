import express from 'express';
import { supabaseAdmin } from '../db/supabaseClient.js';
import { authenticateToken, optionalAuth } from '../middleware/auth.ts';
import { aiEndpointsLimiter } from '../middleware/apiRateLimiter.js';
import { usageQuota } from '../middleware/usageQuota.ts';
import { all425Problems } from '../data/allProblems.js';
import { aiCallWithRetry } from '../utils/aiClient.js';
import { sanitizeDocumentForPrompt, fenceUntrustedContent } from '../utils/promptInjectionGuard.js';
import cacheManager from '../utils/cacheManager.js';
import { getGroqClient } from '../utils/groqClient.js';
import { quotaGuard } from '../services/quotaGuard.js';
import { stripReasoningTokens } from '../services/openRouterService.js';

const router = express.Router();

const slugifyProblemTitle = (value = '') =>
  value
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const resolveProblemId = async (problemIdentifier) => {
  if (!problemIdentifier) return null;

  const rawIdentifier = String(problemIdentifier).trim();
  if (!rawIdentifier) return null;

  // Fast path: numeric ID
  if (/^\d+$/.test(rawIdentifier)) {
    const numericId = Number(rawIdentifier);
    const { data: byId } = await supabaseAdmin
      .from('problems')
      .select('id')
      .eq('id', numericId)
      .maybeSingle();
    if (byId?.id) return byId.id;
  }

  // Check static list first (no DB call)
  const staticMatch =
    all425Problems.find((p) => String(p.id) === rawIdentifier) ||
    all425Problems.find((p) => slugifyProblemTitle(p.title) === slugifyProblemTitle(rawIdentifier)) ||
    all425Problems.find((p) => p.title?.toLowerCase() === rawIdentifier.toLowerCase()) ||
    null;

  // Build a targeted DB ilike query instead of fetching 1500 rows
  const titleFromSlug = rawIdentifier.replace(/[-_]+/g, ' ').trim();
  const searchTitle = staticMatch?.title || titleFromSlug;

  const { data: candidates } = await supabaseAdmin
    .from('problems')
    .select('id, title')
    .ilike('title', searchTitle)
    .limit(5);

  if (Array.isArray(candidates) && candidates.length > 0) {
    return candidates[0].id;
  }

  return null;
};

const FALLBACK_SOLUTIONS = {
  'two sum': {
    python: `class Solution:\n    def twoSum(self, nums, target):\n        seen = {}\n        for index, num in enumerate(nums):\n            complement = target - num\n            if complement in seen:\n                return [seen[complement], index]\n            seen[num] = index\n        return []`,
    javascript: `class Solution {\n  twoSum(nums, target) {\n    const seen = new Map();\n    for (let index = 0; index < nums.length; index++) {\n      const complement = target - nums[index];\n      if (seen.has(complement)) {\n        return [seen.get(complement), index];\n      }\n      seen.set(nums[index], index);\n    }\n    return [];\n  }\n}`,
    cpp: `class Solution {\npublic:\n    vector<int> twoSum(vector<int>& nums, int target) {\n        unordered_map<int, int> seen;\n        for (int index = 0; index < nums.size(); index++) {\n            int complement = target - nums[index];\n            if (seen.count(complement)) {\n                return {seen[complement], index};\n            }\n            seen[nums[index]] = index;\n        }\n        return {};\n    }\n};`,
    java: `class Solution {\n    public int[] twoSum(int[] nums, int target) {\n        Map<Integer, Integer> seen = new HashMap<>();\n        for (int index = 0; index < nums.length; index++) {\n            int complement = target - nums[index];\n            if (seen.containsKey(complement)) {\n                return new int[] { seen.get(complement), index };\n            }\n            seen.put(nums[index], index);\n        }\n        return new int[0];\n    }\n}`,
  },
};

const isCompleteSolution = (solution) => {
  if (!solution || typeof solution !== 'object') return false;
  return ['python', 'javascript', 'cpp', 'java'].every((language) => {
    const value = solution[language];
    return typeof value === 'string' && value.trim().length > 0;
  });
};

const buildFallbackSolution = async (problem) => {
  const fallback = FALLBACK_SOLUTIONS[String(problem?.title || '').toLowerCase()];
  if (fallback) return fallback;

  const groq = getGroqClient();
  const solModel = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  if (!groq || !quotaGuard.canUseModel(solModel, 1500).allowed) return null;

  const safeTitle = sanitizeDocumentForPrompt(String(problem?.title || ''), 200);
  const safeDescription = sanitizeDocumentForPrompt(String(problem?.description || ''), 1500);

  const prompt = `
You are an expert algorithm software engineer.
Write the optimal solution to the following DSA problem in 4 languages: Python, JavaScript, C++, and Java.
Do NOT include any test runner code, just the function or class definition.
For Python, write classical \`class Solution:\` with \`def functionName(self, ...):\`.
Return the output ONLY as a minified valid JSON object containing exactly 4 keys: "python", "javascript", "cpp", "java", where each value is a raw string of the raw code.
Do NOT include any extra text. Make sure the JSON is totally valid.

Problem Title: ${safeTitle}
Problem Description:
${safeDescription}
`;

  const completion = await aiCallWithRetry({
    operation: () => groq.chat.completions.create({
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
      ...(String(process.env.GROQ_MODEL || 'openai/gpt-oss-120b').includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
      max_tokens: 2048,
    }),
    timeoutMs: 12000,
    maxRetries: 1,
    baseDelayMs: 250,
  });

  quotaGuard.recordUsage({
    provider: 'groq',
    model: solModel,
    promptTokens: completion.usage?.prompt_tokens || 0,
    completionTokens: completion.usage?.completion_tokens || 0,
    totalTokens: completion.usage?.total_tokens || null,
    countTurn: false,
  });
  let parsed;
  try {
    const raw = stripReasoningTokens(completion.choices?.[0]?.message?.content || '');
    parsed = JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, ''));
  } catch {
    return null;
  }
  // Only return if all 4 languages are present and non-empty
  if (!isCompleteSolution(parsed)) return null;
  return parsed;
};

router.get('/patterns', optionalAuth, async (req, res) => {
  try {
    const transformed = await cacheManager.getOrSet('dsa:patterns', async () => {
      // Get patterns with problem counts
      const { data: patterns, error } = await supabaseAdmin
        .from('patterns')
        .select('*, problems(count)')
        .order('id');

      if (error) throw error;

      // Transform to match expected format
      return (patterns || []).map(p => ({
        ...p,
        problem_count: p.problems?.[0]?.count || 0,
        problems: undefined
      }));
    }, 1800);

    res.json({ patterns: transformed });
  } catch (error) {
    console.error('Error fetching patterns:', error);
    res.status(500).json({ error: 'Failed to fetch patterns' });
  }
});

router.get('/patterns/:id', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: pattern, error: patternError } = await supabaseAdmin
      .from('patterns')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (patternError || !pattern) {
      return res.status(404).json({ error: 'Pattern not found' });
    }

    // Get problems for this pattern
    const { data: problems, error: problemsError } = await supabaseAdmin
      .from('problems')
      .select('*')
      .eq('pattern_id', id)
      .order('difficulty')
      .order('id');

    if (problemsError) throw problemsError;

    // If user is authenticated, get their progress
    let problemsWithStatus = problems || [];
    if (req.user) {
      const { data: progress } = await supabaseAdmin
        .from('user_progress')
        .select('problem_id, status')
        .eq('user_id', req.user.id);

      const progressMap = {};
      (progress || []).forEach(p => { progressMap[p.problem_id] = p.status; });

      problemsWithStatus = problemsWithStatus.map(p => ({
        ...p,
        user_status: progressMap[p.id] || 'not_started'
      }));
    }

    res.json({
      pattern,
      problems: problemsWithStatus
    });
  } catch (error) {
    console.error('Error fetching pattern:', error);
    res.status(500).json({ error: 'Failed to fetch pattern' });
  }
});

router.get('/problems/:id', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const canonicalProblemId = await resolveProblemId(id);

    if (!canonicalProblemId) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const { data: problem, error } = await supabaseAdmin
      .from('problems')
      .select('*, patterns(name, category)')
      .eq('id', canonicalProblemId)
      .maybeSingle();

    if (error || !problem) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    // Filter out hidden test cases so they are never leaked in client-facing payloads
    const sanitizedTestCases = Array.isArray(problem.test_cases)
      ? problem.test_cases.filter((tc) => !tc?.hidden && !tc?.is_hidden)
      : problem.test_cases;
    const sanitizedExtendedCases = Array.isArray(problem.extended_test_cases)
      ? problem.extended_test_cases.filter((tc) => !tc?.hidden && !tc?.is_hidden)
      : (problem.extended_test_cases || []);

    // Flatten pattern data
    const transformed = {
      ...problem,
      test_cases: sanitizedTestCases,
      extended_test_cases: sanitizedExtendedCases,
      pattern_name: problem.patterns?.name,
      pattern_category: problem.patterns?.category,
      patterns: undefined
    };

    let userProgress = null;
    if (req.user) {
      const { data: progress } = await supabaseAdmin
        .from('user_progress')
        .select('*')
        .eq('user_id', req.user.id)
        .eq('problem_id', canonicalProblemId)
        .maybeSingle();
      userProgress = progress || null;
    }

    res.json({
      problem: transformed,
      exploration: {
        exploreQuestions: problem.explore_questions || [],
        extendedTestCases: sanitizedExtendedCases,
        metadata: problem.exploration_metadata || {}
      },
      userProgress
    });
  } catch (error) {
    console.error('Error fetching problem:', error);
    res.status(500).json({ error: 'Failed to fetch problem' });
  }
});

router.get('/problems/:id/explore', optionalAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const canonicalProblemId = await resolveProblemId(id);

    if (!canonicalProblemId) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const { data: problem, error } = await supabaseAdmin
      .from('problems')
      .select('id, title, difficulty, explore_questions, extended_test_cases, exploration_metadata')
      .eq('id', canonicalProblemId)
      .maybeSingle();

    if (error || !problem) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const sanitizedExtendedCases = Array.isArray(problem.extended_test_cases)
      ? problem.extended_test_cases.filter((tc) => !tc?.hidden && !tc?.is_hidden)
      : (problem.extended_test_cases || []);

    res.json({
      problemId: problem.id,
      title: problem.title,
      difficulty: problem.difficulty,
      exploreQuestions: problem.explore_questions || [],
      extendedTestCases: sanitizedExtendedCases,
      metadata: problem.exploration_metadata || {},
      statistics: {
        questionsCount: (problem.explore_questions || []).length,
        testCasesCount: sanitizedExtendedCases.length
      }
    });
  } catch (error) {
    console.error('Error fetching explore questions:', error);
    res.status(500).json({ error: 'Failed to fetch explore questions' });
  }
});

router.get('/problems/:id/solution', authenticateToken, aiEndpointsLimiter, async (req, res) => {
  try {
    const { id } = req.params;
    const canonicalProblemId = await resolveProblemId(id);

    if (!canonicalProblemId) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const { data: problem, error } = await supabaseAdmin
      .from('problems')
      .select('id, title, description, solution_code')
      .eq('id', canonicalProblemId)
      .maybeSingle();

    if (error || !problem) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    if (!isCompleteSolution(problem.solution_code)) {
      let fallbackSolution = null;
      try {
        fallbackSolution = await buildFallbackSolution(problem);
      } catch (aiErr) {
        console.warn('Fallback solution generation failed:', aiErr?.message || aiErr);
      }

      if (fallbackSolution) {
        await supabaseAdmin
          .from('problems')
          .update({ solution_code: fallbackSolution })
          .eq('id', canonicalProblemId);

        return res.json({ solution: fallbackSolution });
      }
    }

    res.json({ solution: problem.solution_code || null });
  } catch (error) {
    console.error('Error fetching solution:', error);
    res.status(500).json({ error: 'Failed to fetch solution' });
  }
});

router.get('/progress', authenticateToken, async (req, res) => {
  try {
    // Get user progress with problem details
    const { data: progressData, error } = await supabaseAdmin
      .from('user_progress')
      .select('*, problems(title, difficulty)')
      .eq('user_id', req.user.id);

    if (error) throw error;

    const items = progressData || [];
    const solved = items.filter(i => i.status === 'solved');
    const attempted = items.filter(i => i.status === 'attempted');

    const solveDates = solved.map(i => {
      if (!i.solved_at) return null;
      const d = new Date(i.solved_at);
      return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
    }).filter(Boolean);
    const uniqueSortedDates = [...new Set(solveDates)].sort().reverse();
    let currentStreak = 0;
    const now = new Date();
    const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const yesterdayUtc = new Date(todayUtc.getTime() - 86400000);
    if (uniqueSortedDates.length > 0) {
      const today = todayUtc.toISOString().slice(0, 10);
      const yesterday = yesterdayUtc.toISOString().slice(0, 10);

      if (uniqueSortedDates[0] === today || uniqueSortedDates[0] === yesterday) {
        const cursorDate = new Date(uniqueSortedDates[0] === yesterday ? yesterdayUtc.getTime() : todayUtc.getTime());
        for (let i = 0; i < uniqueSortedDates.length; i++) {
          const expectedStr = cursorDate.toISOString().slice(0, 10);
          if (uniqueSortedDates[i] === expectedStr) {
            currentStreak++;
            cursorDate.setUTCDate(cursorDate.getUTCDate() - 1);
          } else {
            break;
          }
        }
      }
    }

    const weekAgo = new Date(todayUtc.getTime() - 7 * 86400000);
    const weekSolvedCount = solved.filter(i => {
      if (!i.solved_at) return false;
      const d = new Date(i.solved_at);
      return !Number.isNaN(d.getTime()) && d >= weekAgo;
    }).length;

    const stats = {
      total_solved: solved.length,
      problems_solved: solved.length,
      easy_solved: solved.filter(i => i.problems?.difficulty === 'Easy').length,
      medium_solved: solved.filter(i => i.problems?.difficulty === 'Medium').length,
      hard_solved: solved.filter(i => i.problems?.difficulty === 'Hard').length,
      streak: currentStreak,
      week_solved: weekSolvedCount
    };

    // Recent activity (last 10)
    const recentActivity = [...items]
      .sort((a, b) => {
        const timeB = b.last_attempt ? new Date(b.last_attempt).getTime() : 0;
        const timeA = a.last_attempt ? new Date(a.last_attempt).getTime() : 0;
        return (Number.isNaN(timeB) ? 0 : timeB) - (Number.isNaN(timeA) ? 0 : timeA);
      })
      .slice(0, 10)
      .map(i => ({
        title: i.problems?.title,
        difficulty: i.problems?.difficulty,
        status: i.status,
        last_attempt: i.last_attempt,
        problem_id: i.problem_id
      }));

    res.json({ 
      stats, 
      recentActivity,
      solvedProblemIds: solved.map(i => i.problem_id),
      attemptedProblemIds: attempted.map(i => i.problem_id)
    });
  } catch (error) {
    console.error('Error fetching progress:', error);
    res.status(500).json({ error: 'Failed to fetch progress' });
  }
});

router.post('/ai', aiEndpointsLimiter, optionalAuth, usageQuota('ai'), async (req, res) => {
  try {
    const { prompt, code, language, problemId, problemTitle } = req.body;

    if (typeof prompt !== 'string' || !prompt.trim()) {
      return res.status(400).json({ error: 'Prompt is required' });
    }

    if (!groq) {
      return res.json({
        response: "AI assistant is not available right now. Please try again later.",
        degraded: true,
      });
    }

    let resolvedProblemTitle = problemTitle || null;
    let resolvedProblemDescription = null;
    let resolvedDifficulty = null;

    if (problemId) {
      try {
        const canonicalId = await resolveProblemId(problemId);
        if (canonicalId) {
          const { data: pData } = await supabaseAdmin
            .from('problems')
            .select('title, difficulty, description')
            .eq('id', canonicalId)
            .maybeSingle();
          if (pData) {
            resolvedProblemTitle = resolvedProblemTitle || pData.title;
            resolvedProblemDescription = pData.description;
            resolvedDifficulty = pData.difficulty;
          }
        }
        if (!resolvedProblemTitle) {
          const staticMatch =
            all425Problems.find((p) => String(p.id) === String(problemId)) ||
            all425Problems.find((p) => slugifyProblemTitle(p.title) === slugifyProblemTitle(String(problemId))) ||
            all425Problems.find((p) => p.title?.toLowerCase() === String(problemId).toLowerCase()) ||
            null;
          if (staticMatch) {
            resolvedProblemTitle = resolvedProblemTitle || staticMatch.title;
            resolvedProblemDescription = resolvedProblemDescription || staticMatch.description;
            resolvedDifficulty = resolvedDifficulty || staticMatch.difficulty;
          }
        }
      } catch (err) {
        console.warn('Could not resolve problem context for AI:', err.message);
      }
    }

    const systemPrompt = `You are an expert DSA coding assistant integrated into a LeetCode-style code editor. You help users understand algorithms, debug their code, and improve their solutions.

Guidelines:
- Be concise and technically precise
- When explaining errors, identify the root cause and suggest specific fixes
- When asked about complexity, analyze time and space complexity
- When reviewing code, point out bugs, edge cases, and optimization opportunities
- Use markdown formatting with code blocks when showing code
- Do NOT write the entire solution unless the user asks for it`;

    const safePrompt = sanitizeDocumentForPrompt(prompt.trim(), 4000);
    const contextParts = [];
    if (resolvedProblemTitle || problemId) {
      const titleStr = resolvedProblemTitle || problemId;
      const diffStr = resolvedDifficulty ? ` (${resolvedDifficulty})` : '';
      const descStr = resolvedProblemDescription ? `\nDescription: ${sanitizeDocumentForPrompt(resolvedProblemDescription, 1000)}` : '';
      contextParts.push(`### Problem Context:\nProblem: ${titleStr}${diffStr}${descStr}`);
    }
    if (typeof code === 'string' && code.trim()) {
      const fencedCode = fenceUntrustedContent(code, `candidate_code_${language || 'unknown'}`, 8000);
      contextParts.push(`### Candidate's Code (${language || 'unknown'}):\n${fencedCode}`);
    }
    contextParts.push(`### Candidate Query:\n${safePrompt}`);

    const userMessageContent = contextParts.join('\n\n');

    const groq = getGroqClient();
    const chatModel = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
    if (!groq || !quotaGuard.canUseModel(chatModel, 1500).allowed) {
      return res.json({ response: 'AI assistance is temporarily unavailable due to rate limits. Please try again shortly.', degraded: true });
    }
    const completion = await aiCallWithRetry({
      operation: () => groq.chat.completions.create({
        model: chatModel,
        ...(chatModel.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessageContent },
        ],
        temperature: 0.5,
        max_tokens: 2048,
      }),
      timeoutMs: 15000,
      maxRetries: 1,
      baseDelayMs: 250,
    });
    quotaGuard.recordUsage({
      provider: 'groq',
      model: chatModel,
      promptTokens: completion.usage?.prompt_tokens || 0,
      completionTokens: completion.usage?.completion_tokens || 0,
      totalTokens: completion.usage?.total_tokens || null,
      userId: req.user?.id || null,
      countTurn: false,
    });

    const responseContent = stripReasoningTokens(completion.choices?.[0]?.message?.content || '');

    res.json({ response: responseContent });
  } catch (error) {
    console.error('Error in DSA AI chat:', error.message || error);
    res.json({
      response: "I encountered an error processing your request. Please try again.",
      degraded: true,
    });
  }
});

export default router;
