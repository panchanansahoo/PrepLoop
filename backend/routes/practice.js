import express from 'express';
import fs from 'fs';
import vm from 'vm';
import os from 'os';
import path from 'path';
import { supabaseAdmin } from '../db/supabaseClient.js';
import crypto from 'crypto';
import { authenticateToken, optionalAuth } from '../middleware/auth.ts';
import {
  all425Problems,
  getAllPatterns,
  getAllCompanies,
  getStatistics,
} from '../data/allProblems.js';
import { SQL_PROBLEMS, getSQLProblemById } from '@preploop/contracts/sql-problems';
import { CodeRunRequestSchema, CodeSubmissionRequestSchema } from '@preploop/contracts/submission';
import { getSchemaById } from '../data/sqlSchemas.js';
import {
  executeCode,
  buildTestWrapper,
  parseTestResults,
  execFileAsync,
  detectDangerousCode,
  SANDBOX_ENV,
} from '../utils/executeCode.js';
import { applyCoinTransaction } from '../utils/coinTransactions.js';
import { generateMissingTestCases } from '../services/aiService.js';
import { createLogger } from '../utils/structuredLogger.js';
import { codeExecutionLimiter } from '../middleware/rateLimiter.js';

const router = express.Router();
const logger = createLogger('practice-routes');
const PROBLEM_SOLVE_COIN_REWARD = 5;
const MAX_LINT_CODE_LENGTH = Number.parseInt(process.env.MAX_LINT_CODE_LENGTH || '100000', 10);
export const MAX_SUBMIT_CODE_LENGTH = Number.parseInt(process.env.MAX_SUBMIT_CODE_LENGTH || '100000', 10);
export const MAX_BATCH_INPUTS = Number.parseInt(process.env.MAX_BATCH_INPUTS || '20', 10);

const isSchemaMissingError = (error) => {
  const code = String(error?.code || '').toUpperCase();
  const combined =
    `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`.toLowerCase();
  return (
    code === '42703' ||
    code === '42P01' ||
    combined.includes('does not exist') ||
    combined.includes('could not find') ||
    combined.includes('relationship')
  );
};

const isProfilesAccessBlocked = (error) => {
  const code = String(error?.code || '').toUpperCase();
  const message = String(error?.message || '').toLowerCase();
  return code === '42P17' || message.includes('infinite recursion detected in policy');
};

const awardFirstSolveCoins = async ({ userId, problemId, problemTitle }) => {
  const description = `Problem solved: ${problemId} - ${problemTitle || 'Unknown Problem'}`.slice(
    0,
    160
  );
  const referenceKey = `problem_solve:${userId}:${problemId}`;

  const atomicResult = await applyCoinTransaction({
    userId,
    amount: PROBLEM_SOLVE_COIN_REWARD,
    type: 'earn',
    description,
    referenceKey,
  });

  if (atomicResult.handled) {
    if (!atomicResult.success) {
      throw new Error(atomicResult.error || 'Failed to award first solve coins');
    }

    return {
      coinsAwarded: atomicResult.applied ? PROBLEM_SOLVE_COIN_REWARD : 0,
      currentCoins: atomicResult.balance,
    };
  }

  const { data: existingReward } = await supabaseAdmin
    .from('coin_transactions')
    .select('id')
    .eq('user_id', userId)
    .eq('type', 'earn')
    .eq('reference_key', referenceKey)
    .limit(1);

  if (existingReward?.length) {
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('coins')
      .eq('id', userId)
      .single();

    return { coinsAwarded: 0, currentCoins: profile?.coins || 0 };
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('coins')
    .eq('id', userId)
    .single();

  if (profileError) throw profileError;

  const currentCoins = profile?.coins || 0;
  const newBalance = currentCoins + PROBLEM_SOLVE_COIN_REWARD;

  // Record unique reference_key transaction first so concurrent callers hit unique violation cleanly
  const { error: txInsertError } = await supabaseAdmin.from('coin_transactions').insert({
    user_id: userId,
    amount: PROBLEM_SOLVE_COIN_REWARD,
    type: 'earn',
    description,
    reference_key: referenceKey,
  });

  if (txInsertError) {
    if (txInsertError.code === '23505') {
      return { coinsAwarded: 0, currentCoins };
    }
    throw txInsertError;
  }

  // Optimistic CAS update on previous balance to prevent lost updates under fallback mode
  const { data: casUpdated, error: updateError } = await supabaseAdmin
    .from('profiles')
    .update({ coins: newBalance })
    .eq('id', userId)
    .eq('coins', currentCoins)
    .select('coins')
    .maybeSingle();

  if (updateError) throw updateError;
  if (!casUpdated) {
    // Re-read once and retry CAS if concurrent unrelated coin tx modified balance
    const { data: freshProfile, error: refetchErr } = await supabaseAdmin
      .from('profiles')
      .select('coins')
      .eq('id', userId)
      .single();
    if (refetchErr) throw refetchErr;
    const retryBase = freshProfile?.coins || 0;
    const retryTarget = retryBase + PROBLEM_SOLVE_COIN_REWARD;
    const { error: retryErr } = await supabaseAdmin
      .from('profiles')
      .update({ coins: retryTarget })
      .eq('id', userId)
      .eq('coins', retryBase);
    if (retryErr) throw retryErr;
    return { coinsAwarded: PROBLEM_SOLVE_COIN_REWARD, currentCoins: retryTarget };
  }

  return { coinsAwarded: PROBLEM_SOLVE_COIN_REWARD, currentCoins: casUpdated.coins ?? newBalance };
};

const slugifyProblemTitle = (value = '') =>
  value
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const detectFunctionName = (starterCode = '', userCode = '', language = '') => {
  const code = (starterCode || userCode || '').toString();

  if (language === 'python') {
    // Prefer Solution class method when present (most LeetCode-style Python problems).
    const solutionMethodMatch = code.match(/class\s+Solution[\s\S]*?def\s+([A-Za-z_]\w*)\s*\(/);
    if (solutionMethodMatch?.[1]) return solutionMethodMatch[1];

    const pyDefMatch = code.match(/def\s+([A-Za-z_]\w*)\s*\(/);
    if (pyDefMatch?.[1] && pyDefMatch[1] !== '__init__') return pyDefMatch[1];
  }

  if (language === 'javascript' || language === 'typescript') {
    const solutionMethodMatch = code.match(
      /class\s+Solution[\s\S]*?(?:^|\n)\s*(?!constructor\b)([A-Za-z_]\w*)\s*\(/m
    );
    if (solutionMethodMatch?.[1]) return solutionMethodMatch[1];

    const fnDeclMatch = code.match(/function\s+([A-Za-z_]\w*)\s*\(/);
    if (fnDeclMatch?.[1]) return fnDeclMatch[1];

    const fnExprMatch = code.match(
      /(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*(?:\([^)]*\)|[A-Za-z_]\w*)\s*=>/
    );
    if (fnExprMatch?.[1]) return fnExprMatch[1];

    const assignedFnMatch = code.match(/(?:const|let|var)\s+([A-Za-z_]\w*)\s*=\s*function\s*\(/);
    if (assignedFnMatch?.[1]) return assignedFnMatch[1];
  }

  const fallbackMatch = code.match(/(?:def|function|const|let|var)\s+([A-Za-z_]\w*)/);
  return fallbackMatch?.[1] || 'solve';
};

const stableStringify = (value) => {
  if (value === null || value === undefined) return String(value);
  if (typeof value !== 'object') return String(value);

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
};

const normalizeTextOutput = (value) =>
  String(value ?? '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();

const tryParseJsonValue = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const JUDGE_PROFILE_BY_SLUG = {
  // Flat arrays where order is not semantically important.
  'two-sum': 'unordered-flat-array',
  'top-k-frequent-elements': 'unordered-flat-array',
  'intersection-of-two-arrays': 'unordered-flat-array',
  'intersection-of-two-arrays-ii': 'unordered-flat-array',
  'find-all-numbers-disappeared-in-array': 'unordered-flat-array',
  'find-all-duplicates-in-array': 'unordered-flat-array',
  'majority-element-ii': 'unordered-flat-array',
  'word-search-ii': 'unordered-flat-array',
  'letter-combinations-of-a-phone-number': 'unordered-flat-array',
  'generate-parentheses': 'unordered-flat-array',
  'letter-case-permutation': 'unordered-flat-array',
  'restore-ip-addresses': 'unordered-flat-array',
  'course-schedule-ii': 'unordered-flat-array',
  'minimum-height-trees': 'unordered-flat-array',

  // Nested arrays where both outer and inner order can vary.
  '3sum': 'unordered-nested-unordered',
  '4sum': 'unordered-nested-unordered',
  subsets: 'unordered-nested-unordered',
  'subsets-ii': 'unordered-nested-unordered',
  'combination-sum': 'unordered-nested-unordered',
  'combination-sum-ii': 'unordered-nested-unordered',
  'combination-sum-iii': 'unordered-nested-unordered',
  combinations: 'unordered-nested-unordered',

  // Nested arrays where outer order can vary but inner order matters.
  permutations: 'unordered-nested-ordered',
  'permutations-ii': 'unordered-nested-ordered',
  'palindrome-partitioning': 'unordered-nested-ordered',
  'n-queens': 'unordered-nested-ordered',
  'all-paths-from-source-to-target': 'unordered-nested-ordered',
  'word-ladder-ii': 'unordered-nested-ordered',
  'pacific-atlantic-water-flow': 'unordered-nested-ordered',
  'path-sum-ii': 'unordered-nested-ordered',

  // Grouping outputs where order of groups/items is not semantically important.
  'group-anagrams': 'unordered-anagram-groups',
};

const JUDGE_PROFILE_BY_FUNCTION_NAME = {
  twosum: 'unordered-flat-array',
  topkfrequent: 'unordered-flat-array',
  intersection: 'unordered-flat-array',
  intersect: 'unordered-flat-array',
  finddisappearednumbers: 'unordered-flat-array',
  findduplicates: 'unordered-flat-array',
  majorityelement: 'unordered-flat-array',
  findwords: 'unordered-flat-array',
  lettercombinations: 'unordered-flat-array',
  generateparenthesis: 'unordered-flat-array',
  lettercasepermutation: 'unordered-flat-array',
  restoreipaddresses: 'unordered-flat-array',
  findorder: 'unordered-flat-array',
  findminheighttrees: 'unordered-flat-array',
  threesum: 'unordered-nested-unordered',
  foursum: 'unordered-nested-unordered',
  subsets: 'unordered-nested-unordered',
  combinationsum: 'unordered-nested-unordered',
  combinationsum3: 'unordered-nested-unordered',
  combine: 'unordered-nested-unordered',
  permute: 'unordered-nested-ordered',
  permuteunique: 'unordered-nested-ordered',
  partition: 'unordered-nested-ordered',
  solvenqueens: 'unordered-nested-ordered',
  allpathssourcetarget: 'unordered-nested-ordered',
  findladders: 'unordered-nested-ordered',
  pacificatlantic: 'unordered-nested-ordered',
  groupanagrams: 'unordered-anagram-groups',
};

const getJudgeProfile = (problemTitle = '', fnName = '') => {
  const slug = slugifyProblemTitle(problemTitle);
  if (JUDGE_PROFILE_BY_SLUG[slug]) {
    return JUDGE_PROFILE_BY_SLUG[slug];
  }

  const normalizedFnName = String(fnName || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (JUDGE_PROFILE_BY_FUNCTION_NAME[normalizedFnName]) {
    return JUDGE_PROFILE_BY_FUNCTION_NAME[normalizedFnName];
  }

  return 'strict';
};

const toComparableValue = (value) => {
  if (typeof value !== 'string') return value;
  const parsed = tryParseJsonValue(value);
  return parsed !== null ? parsed : value;
};

const normalizeUnorderedFlatArray = (arr) => arr.map((item) => stableStringify(item)).sort();

const normalizeUnorderedNestedOrderedArray = (arr) =>
  arr.map((item) => stableStringify(item)).sort();

const normalizeUnorderedNestedUnorderedArray = (arr) =>
  arr
    .map((item) => {
      if (!Array.isArray(item)) return stableStringify(item);
      const normalizedInner = item.map((inner) => stableStringify(inner)).sort();
      return `[${normalizedInner.join(',')}]`;
    })
    .sort();

const normalizeAnagramGroups = (arr) =>
  arr
    .map((group) => {
      if (!Array.isArray(group)) return stableStringify(group);
      const normalizedGroup = group.map((word) => String(word)).sort();
      return `[${normalizedGroup.join(',')}]`;
    })
    .sort();

const compareExpectedActual = (expected, actual, judgeProfile = 'strict') => {
  const expectedStr = normalizeTextOutput(expected);
  const actualStr = normalizeTextOutput(actual);

  if (expectedStr === actualStr) return true;

  const expectedNum = Number(expectedStr);
  const actualNum = Number(actualStr);
  if (!Number.isNaN(expectedNum) && !Number.isNaN(actualNum)) {
    return Math.abs(expectedNum - actualNum) <= 1e-6;
  }

  const parsedExpectedFromActual = tryParseJsonValue(actualStr);
  const parsedActualFromExpected = tryParseJsonValue(expectedStr);

  if (parsedExpectedFromActual !== null) {
    const normalizedExpected =
      typeof expected === 'string' ? (tryParseJsonValue(expectedStr) ?? expectedStr) : expected;
    if (stableStringify(normalizedExpected) === stableStringify(parsedExpectedFromActual)) {
      return true;
    }
  }

  if (parsedActualFromExpected !== null) {
    const normalizedActual =
      typeof actual === 'string' ? (tryParseJsonValue(actualStr) ?? actualStr) : actual;
    if (stableStringify(parsedActualFromExpected) === stableStringify(normalizedActual)) {
      return true;
    }
  }

  // LeetCode-like custom comparators for order-insensitive outputs.
  const expectedValue = toComparableValue(expected);
  const actualValue = toComparableValue(actual);

  if (judgeProfile === 'unordered-flat-array') {
    if (Array.isArray(expectedValue) && Array.isArray(actualValue)) {
      return (
        stableStringify(normalizeUnorderedFlatArray(expectedValue)) ===
        stableStringify(normalizeUnorderedFlatArray(actualValue))
      );
    }
  }

  if (judgeProfile === 'unordered-nested-ordered') {
    if (Array.isArray(expectedValue) && Array.isArray(actualValue)) {
      return (
        stableStringify(normalizeUnorderedNestedOrderedArray(expectedValue)) ===
        stableStringify(normalizeUnorderedNestedOrderedArray(actualValue))
      );
    }
  }

  if (judgeProfile === 'unordered-nested-unordered') {
    if (Array.isArray(expectedValue) && Array.isArray(actualValue)) {
      return (
        stableStringify(normalizeUnorderedNestedUnorderedArray(expectedValue)) ===
        stableStringify(normalizeUnorderedNestedUnorderedArray(actualValue))
      );
    }
  }

  if (judgeProfile === 'unordered-anagram-groups') {
    if (Array.isArray(expectedValue) && Array.isArray(actualValue)) {
      return (
        stableStringify(normalizeAnagramGroups(expectedValue)) ===
        stableStringify(normalizeAnagramGroups(actualValue))
      );
    }
  }

  return false;
};

const inputToStdinString = (input) => {
  if (typeof input === 'string') return input;
  if (Array.isArray(input))
    return input.map((item) => (typeof item === 'string' ? item : JSON.stringify(item))).join('\n');
  if (input === null || input === undefined) return '';
  return JSON.stringify(input);
};

const normalizeLintLanguage = (value = '') => {
  const raw = String(value || '')
    .trim()
    .toLowerCase();
  const aliases = {
    js: 'javascript',
    node: 'javascript',
    py: 'python',
    python3: 'python',
    cxx: 'cpp',
    'c++': 'cpp',
  };
  return aliases[raw] || raw;
};

const resolvePythonCommand = async () => {
  const candidates = ['python3', 'python', 'py'];
  for (const cmd of candidates) {
    try {
      await execFileAsync(cmd, ['--version'], { timeout: 3000, env: SANDBOX_ENV });
      return cmd;
    } catch {
      // try next command
    }
  }
  return null;
};

const resolveCommand = async (candidates = []) => {
  for (const cmd of candidates) {
    try {
      await execFileAsync(cmd, ['--version'], { timeout: 3000, env: SANDBOX_ENV });
      return cmd;
    } catch {
      // try next command
    }
  }
  return null;
};

const extractPythonSyntaxError = (stderr = '') => {
  const output = String(stderr || '');
  const lineMatch = output.match(/line\s+(\d+)/i);
  const line = lineMatch?.[1] ? Number(lineMatch[1]) : 1;

  const lines = output
    .split('\n')
    .map((lineText) => lineText.trimEnd())
    .filter(Boolean);

  let col = 1;
  const caretLine = lines.find((lineText) => lineText.includes('^'));
  if (caretLine) {
    col = Math.max(1, caretLine.indexOf('^') + 1);
  }

  const syntaxLine =
    lines.find((lineText) => lineText.trim().startsWith('SyntaxError')) || 'Syntax error';
  return {
    line: Number.isFinite(line) ? line : 1,
    col,
    severity: 'error',
    message: syntaxLine.trim(),
  };
};

const extractCompilerSyntaxErrors = (stderr = '', fallbackMessage = 'Syntax error') => {
  const output = String(stderr || '')
    .replace(/\u001b\[[0-9;]*m/g, '') // eslint-disable-line no-control-regex
    .replace(/\r/g, '');
  const lines = output.split('\n');
  const errors = [];

  const colonLineColStyle = /:(\d+):(\d+):\s*(fatal error|error|warning)[:\s]+(.+)$/i;
  const parenLineColStyle = /\((\d+),(\d+)\):\s*(fatal error|error|warning)[:\s]+(.+)$/i;
  const lineOnlyStyle = /:(\d+):\s*(fatal error|error|warning)[:\s]+(.+)$/i;
  const pythonicLineOnlyStyle = /line\s+(\d+).*?(fatal error|error|warning)[:\s]+(.+)$/i;

  for (let i = 0; i < lines.length; i += 1) {
    const lineText = lines[i] || '';

    const colonLineColMatch = lineText.match(colonLineColStyle);
    if (colonLineColMatch) {
      errors.push({
        line: Number(colonLineColMatch[1]) || 1,
        col: Number(colonLineColMatch[2]) || 1,
        severity: colonLineColMatch[3].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: colonLineColMatch[4].trim(),
      });
      continue;
    }

    const parenLineColMatch = lineText.match(parenLineColStyle);
    if (parenLineColMatch) {
      errors.push({
        line: Number(parenLineColMatch[1]) || 1,
        col: Number(parenLineColMatch[2]) || 1,
        severity: parenLineColMatch[3].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: parenLineColMatch[4].trim(),
      });
      continue;
    }

    const lineOnlyMatch = lineText.match(lineOnlyStyle);
    if (lineOnlyMatch) {
      const pointerLine = lines[i + 2] || '';
      const caretIndex = pointerLine.indexOf('^');
      errors.push({
        line: Number(lineOnlyMatch[1]) || 1,
        col: caretIndex >= 0 ? caretIndex + 1 : 1,
        severity: lineOnlyMatch[2].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: lineOnlyMatch[3].trim(),
      });
      continue;
    }

    const pythonicLineOnlyMatch = lineText.match(pythonicLineOnlyStyle);
    if (pythonicLineOnlyMatch) {
      errors.push({
        line: Number(pythonicLineOnlyMatch[1]) || 1,
        col: 1,
        severity: pythonicLineOnlyMatch[2].toLowerCase().includes('warning') ? 'warning' : 'error',
        message: pythonicLineOnlyMatch[3].trim(),
      });
      continue;
    }
  }

  if (errors.length > 0) return errors.slice(0, 20);

  const firstMeaningfulLine = lines
    .map((lineText) => lineText.trim())
    .find(
      (lineText) =>
        lineText && !lineText.startsWith('^') && !lineText.includes('compilation terminated')
    );

  return [{ line: 1, col: 1, severity: 'error', message: firstMeaningfulLine || fallbackMessage }];
};

const evaluateWithStdinCases = async (code, language, testCases = [], judgeProfile = 'strict') => {
  const testResults = [];
  let testsPassed = 0;

  for (const tc of testCases) {
    const inputText = inputToStdinString(tc?.input);
    const execResult = await executeCode(code, language, inputText);

    const actual = execResult.success
      ? normalizeTextOutput(execResult.output)
      : execResult.error || 'Runtime Error';
    const expected = tc?.output;
    const passed = execResult.success && compareExpectedActual(expected, actual, judgeProfile);

    if (passed) testsPassed += 1;

    const isHidden = Boolean(tc?.hidden || tc?.is_hidden);
    testResults.push({
      passed,
      hidden: isHidden,
      expected: isHidden ? '[Hidden Test Case]' : expected,
      actual: isHidden ? (passed ? '[Hidden Passed]' : '[Hidden Failed]') : actual,
      input: isHidden ? '[Hidden Input]' : tc?.input,
      ...(execResult.success ? {} : (isHidden ? {} : { error: execResult.error || 'Runtime Error' })),
    });
  }

  return { testResults, testsPassed };
};

const resolveProblemRecord = async (problemIdentifier) => {
  if (!problemIdentifier) return null;

  const identifierValue =
    typeof problemIdentifier === 'object' && problemIdentifier !== null
      ? (problemIdentifier.id ??
        problemIdentifier.problemId ??
        problemIdentifier.slug ??
        problemIdentifier.title ??
        '')
      : problemIdentifier;

  const rawIdentifier = String(identifierValue).trim();
  if (!rawIdentifier) return null;

  // Fast path: numeric ID
  if (/^\d+$/.test(rawIdentifier)) {
    const numericId = Number(rawIdentifier);
    const { data: byId } = await supabaseAdmin
      .from('problems')
      .select('id, title, test_cases, starter_code, examples')
      .eq('id', numericId)
      .single();
    if (byId) return byId;
  }

  // Check static list first (no DB call)
  const titleFromSlug = rawIdentifier.replace(/[-_]+/g, ' ').trim();
  const staticMatch =
    all425Problems.find((p) => String(p.id) === rawIdentifier) ||
    all425Problems.find(
      (p) => slugifyProblemTitle(p.title) === slugifyProblemTitle(rawIdentifier)
    ) ||
    all425Problems.find((p) => p.title?.toLowerCase() === rawIdentifier.toLowerCase()) ||
    null;

  const searchTitle = staticMatch?.title || titleFromSlug;

  // Targeted DB ilike query instead of fetching 1500 rows
  const { data: candidates } = await supabaseAdmin
    .from('problems')
    .select('id, title, test_cases, starter_code, examples')
    .ilike('title', searchTitle)
    .limit(5);

  if (Array.isArray(candidates) && candidates.length > 0) {
    return candidates[0];
  }

  // Auto-seeding for submissions: if we have a static match but no DB record, insert it on the fly
  if (staticMatch) {
    try {
      const { data: newProblem, error } = await supabaseAdmin.from('problems').insert({
        title: staticMatch.title,
        description: `Solve the ${staticMatch.title} problem.`,
        difficulty: staticMatch.difficulty || 'Medium',
        pattern_id: null, // We can skip pattern_id mapping for on-the-fly seeds
        constraints: 'N/A',
        examples: [],
        hints: [],
        solution_approach: 'N/A',
        starter_code: {},
        test_cases: [],
        companies: staticMatch.companies || [],
        tags: staticMatch.pattern ? [staticMatch.pattern.toLowerCase().replace(/\\s+/g, '-')] : []
      }).select('id, title, test_cases, starter_code, examples').single();

      if (!error && newProblem) {
        return newProblem;
      }
    } catch (e) {
      console.error('Failed to auto-seed problem:', e);
    }
  }

  return null;
};

const buildRunTestPayload = ({ testResults, passed, total, executionTime }) => ({
  success: true,
  status: passed === total ? 'accepted' : 'wrong_answer',
  testResults,
  passed,
  total,
  testsPassed: passed,
  totalTests: total,
  executionTime: executionTime ?? null,
  message:
    passed === total
      ? 'All test cases passed!'
      : `${passed}/${total} test cases passed`,
});

router.post('/submit', authenticateToken, codeExecutionLimiter, async (req, res) => {
  const { problemId, code, language } = req.body || {};

  if (!problemId || code === undefined || code === null || !language) {
    return res.status(400).json({ error: 'Missing required fields' });
  }

  if (typeof code !== 'string') {
    return res.status(400).json({ error: 'Code must be a string' });
  }

  if (!code.trim()) {
    return res.status(400).json({ error: 'Code is required' });
  }

  if (typeof language !== 'string' || !language.trim()) {
    return res.status(400).json({ error: 'Language must be a non-empty string' });
  }

  if (code.length > MAX_SUBMIT_CODE_LENGTH) {
    return res.status(400).json({ error: `Code is too large. Limit is ${MAX_SUBMIT_CODE_LENGTH} characters.` });
  }

  const parsedSubmit = CodeSubmissionRequestSchema.safeParse({
    problemId,
    code,
    language: language.trim().toLowerCase(),
  });
  if (!parsedSubmit.success) {
    return res.status(400).json({ error: parsedSubmit.error.issues[0]?.message || 'Invalid submission payload' });
  }
  const normalizedLanguage = parsedSubmit.data.language;

  try {
    const problem = await resolveProblemRecord(problemId);

    if (!problem) {
      return res.status(404).json({ error: 'Problem not found' });
    }

    const canonicalProblemId = problem.id;

    let testCases = problem.test_cases || [];
    // Filter out generic placeholder test cases
    testCases = testCases.filter(tc => {
      const isPlaceholderInput = Array.isArray(tc.input) ? tc.input[0] === 'example_input' : tc.input === 'example_input';
      const isPlaceholderOutput = tc.output === 'example_output';
      return !(isPlaceholderInput || isPlaceholderOutput);
    });
    let hasTestCases = Array.isArray(testCases) && testCases.length > 0;
    
    // Trigger AI generation if no test cases are found
    if (!hasTestCases && problem) {
      try {
        const newTestCases = await generateMissingTestCases(problem.title, problem.starter_code?.javascript || problem.starter_code?.python || '');
        if (newTestCases && Array.isArray(newTestCases) && newTestCases.length > 0) {
          await supabaseAdmin.from('problems').update({ test_cases: newTestCases }).eq('id', canonicalProblemId);
          logger.info('Generated and saved test cases for problem', { title: problem.title });
          testCases = newTestCases;
          hasTestCases = true;
        }
      } catch (err) {
        console.error('Failed to generate test cases via background job', err);
      }
    }

    if (!hasTestCases) {
      return res.status(422).json({
        success: false,
        status: 'unverified',
        error: 'No verification test cases are configured for this problem yet. Submission cannot be graded.',
      });
    }

    let testsPassed = 0;
    let testResults = [];

    // Try to detect function name from starter code
    const starterCode = problem.starter_code || {};
    const starterForLang = starterCode[normalizedLanguage] || starterCode.python || '';
    const fnName = detectFunctionName(starterForLang, code, normalizedLanguage);
    const judgeProfile = getJudgeProfile(problem.title, fnName);

    // Build and execute test wrapper for Python and JavaScript
    if ((normalizedLanguage === 'python' || normalizedLanguage === 'javascript') && hasTestCases) {
      const wrappedCode = buildTestWrapper(code, normalizedLanguage, testCases, fnName, starterForLang);
      const result = await executeCode(wrappedCode, normalizedLanguage);

      if (result.success) {
        const parsed = parseTestResults(result.output);
        if (parsed) {
          testResults = parsed.map((r, index) => {
            const isHidden = Boolean(testCases[index]?.hidden || testCases[index]?.is_hidden);
            const passed = !r.error && compareExpectedActual(r.expected, r.actual, judgeProfile);
            return {
              ...r,
              passed,
              hidden: isHidden,
              expected: isHidden ? '[Hidden Test Case]' : r.expected,
              actual: isHidden ? (passed ? '[Hidden Passed]' : '[Hidden Failed]') : r.actual,
              input: isHidden ? '[Hidden Input]' : r.input,
              error: isHidden ? undefined : r.error,
            };
          });
          testsPassed = testResults.filter((r) => r.passed).length;
        } else {
          // Wrapper did not return structured marker, fallback to stdin-based evaluation.
          const evaluated = await evaluateWithStdinCases(code, normalizedLanguage, testCases, judgeProfile);
          testResults = evaluated.testResults;
          testsPassed = evaluated.testsPassed;
        }
      } else {
        testResults = testCases.map((tc) => {
          const isHidden = Boolean(tc?.hidden || tc?.is_hidden);
          return {
            passed: false,
            hidden: isHidden,
            expected: isHidden ? '[Hidden Test Case]' : tc.output,
            actual: isHidden ? '[Hidden Failed]' : (result.error || 'Runtime Error'),
            input: isHidden ? '[Hidden Input]' : tc.input,
            error: isHidden ? undefined : result.error,
          };
        });
      }
    } else {
      const evaluated = await evaluateWithStdinCases(code, normalizedLanguage, testCases, judgeProfile);
      testResults = evaluated.testResults;
      testsPassed = evaluated.testsPassed;
    }

    const totalTests = testCases.length;
    const status = testsPassed === totalTests ? 'accepted' : 'wrong_answer';

    const { data: submission, error: subError } = await supabaseAdmin
      .from('submissions')
      .insert({
        user_id: req.user.id,
        problem_id: canonicalProblemId,
        code,
        language: normalizedLanguage,
        status,
        test_cases_passed: testsPassed,
        total_test_cases: totalTests,
      })
      .select()
      .single();

    if (subError) throw subError;

    // Upsert progress with concurrency-safe status transition so first-solve coins cannot double-fire
    const progressStatus = status === 'accepted' ? 'solved' : 'attempted';
    const { data: existingProgress } = await supabaseAdmin
      .from('user_progress')
      .select('*')
      .eq('user_id', req.user.id)
      .eq('problem_id', canonicalProblemId)
      .maybeSingle();

    let progress;
    let coinsAwarded = 0;
    let coinBalance = null;
    let rewardDegraded = false;
    let isFirstSolve = false;

    if (existingProgress) {
      const nowIso = new Date().toISOString();
      if (progressStatus === 'solved' && existingProgress.status !== 'solved') {
        const { data: promoted, error: promoteErr } = await supabaseAdmin
          .from('user_progress')
          .update({
            attempts: existingProgress.attempts + 1,
            last_attempt: nowIso,
            status: 'solved',
            solved_at: nowIso,
          })
          .eq('user_id', req.user.id)
          .eq('problem_id', canonicalProblemId)
          .neq('status', 'solved')
          .select()
          .maybeSingle();
        if (promoteErr) throw promoteErr;
        if (promoted) {
          progress = promoted;
          isFirstSolve = true;
        }
      }

      if (!progress) {
        const { data, error: updateError } = await supabaseAdmin
          .from('user_progress')
          .update({
            attempts: existingProgress.attempts + 1,
            last_attempt: nowIso,
          })
          .eq('user_id', req.user.id)
          .eq('problem_id', canonicalProblemId)
          .select()
          .single();
        if (updateError) throw updateError;
        progress = data;
      }
    } else {
      const nowIso = new Date().toISOString();
      const { data, error: insertError } = await supabaseAdmin
        .from('user_progress')
        .insert({
          user_id: req.user.id,
          problem_id: canonicalProblemId,
          status: progressStatus,
          attempts: 1,
          last_attempt: nowIso,
          solved_at: progressStatus === 'solved' ? nowIso : null,
        })
        .select()
        .single();

      if (insertError?.code === '23505') {
        const { data: raceExisting } = await supabaseAdmin
          .from('user_progress')
          .select('*')
          .eq('user_id', req.user.id)
          .eq('problem_id', canonicalProblemId)
          .maybeSingle();
        if (progressStatus === 'solved' && raceExisting?.status !== 'solved') {
          const { data: promoted, error: promoteErr } = await supabaseAdmin
            .from('user_progress')
            .update({
              attempts: (raceExisting?.attempts || 1) + 1,
              last_attempt: nowIso,
              status: 'solved',
              solved_at: nowIso,
            })
            .eq('user_id', req.user.id)
            .eq('problem_id', canonicalProblemId)
            .neq('status', 'solved')
            .select()
            .maybeSingle();
          if (promoteErr) throw promoteErr;
          if (promoted) {
            progress = promoted;
            isFirstSolve = true;
          } else {
            progress = raceExisting;
          }
        } else {
          progress = raceExisting;
        }
      } else {
        if (insertError) throw insertError;
        progress = data;
        isFirstSolve = progressStatus === 'solved';
      }
    }

    if (isFirstSolve) {
      try {
        const rewardResult = await awardFirstSolveCoins({
          userId: req.user.id,
          problemId: canonicalProblemId,
          problemTitle: problem.title,
        });
        coinsAwarded = rewardResult.coinsAwarded;
        coinBalance = rewardResult.currentCoins;
      } catch (rewardError) {
        if (isProfilesAccessBlocked(rewardError)) {
          rewardDegraded = true;
        } else {
          throw rewardError;
        }
      }
    }

    res.json({
      success: status === 'accepted',
      status,
      submission,
      progress,
      testResults,
      testsPassed,
      totalTests,
      fallbackMode: !hasTestCases,
      message:
        status === 'accepted'
          ? 'All test cases passed!'
          : `${testsPassed}/${totalTests} test cases passed`,
      coinsAwarded,
      coinBalance,
      degraded: rewardDegraded,
    });
  } catch (error) {
    // L2 & L5: Log via structuredLogger instead of blocking synchronous fs.writeFileSync to process.cwd()
    logger.error('Submission error', { error: error.message, stack: error.stack, userId: req.user?.id });
    if (isSchemaMissingError(error) || isProfilesAccessBlocked(error)) {
      return res.status(503).json({
        error: 'Coins/submission feature is temporarily unavailable.',
        degraded: true,
      });
    }
    // L1: Do not leak error.message directly to client (prevents exposing DB schema, paths, or internals)
    res.status(500).json({ error: 'Failed to submit solution. Please try again later.' });
  }
});

router.get('/submissions', authenticateToken, async (req, res) => {
  try {
    const { problemId } = req.query;

    let query = supabaseAdmin
      .from('submissions')
      .select('*, problems(title)')
      .eq('user_id', req.user.id)
      .order('submitted_at', { ascending: false })
      .limit(50);

    if (problemId) {
      const problem = await resolveProblemRecord(problemId);
      if (problem?.id) {
        query = query.eq('problem_id', problem.id);
      } else {
        return res.json({ submissions: [] });
      }
    }

    const { data, error } = await query;
    if (error) throw error;

    const submissions = (data || []).map((s) => ({
      ...s,
      problem_title: s.problems?.title,
      problems: undefined,
    }));

    res.json({ submissions });
  } catch (error) {
    console.error('Error fetching submissions:', error);
    res.status(500).json({ error: 'Failed to fetch submissions' });
  }
});

router.post('/run', authenticateToken, codeExecutionLimiter, async (req, res) => {
  const { code, language, problemId, testCases: customTestCases } = req.body || {};

  if (!language || typeof language !== 'string') {
    return res.status(400).json({ success: false, error: 'Language is required' });
  }

  if (typeof code !== 'string') {
    return res.status(400).json({ success: false, error: 'Code must be a string' });
  }

  if (!code.trim()) {
    return res.status(400).json({ success: false, error: 'Code is required' });
  }

  if (code.length > MAX_SUBMIT_CODE_LENGTH) {
    return res.status(400).json({
      success: false,
      error: `Code is too large. Limit is ${MAX_SUBMIT_CODE_LENGTH} characters.`,
    });
  }

  const parsedRun = CodeRunRequestSchema.safeParse({
    code,
    language: language.trim().toLowerCase(),
    problemId,
  });
  if (!parsedRun.success) {
    return res.status(400).json({
      success: false,
      error: parsedRun.error.issues[0]?.message || 'Invalid run payload',
    });
  }
  const normalizedLanguage = parsedRun.data.language;

  if (Array.isArray(customTestCases) && customTestCases.length > MAX_BATCH_INPUTS) {
    return res.status(400).json({
      success: false,
      error: `Custom test cases limit is ${MAX_BATCH_INPUTS}`,
    });
  }

  try {
    // If problemId provided, fetch test cases and run against them
    if (problemId) {
      const problem = await resolveProblemRecord(problemId);
      
      let testCases = (Array.isArray(customTestCases) && customTestCases.length > 0)
        ? customTestCases
        : (problem && Array.isArray(problem.test_cases) ? problem.test_cases : []);

      // Filter out generic placeholder test cases
      testCases = testCases.filter(tc => {
        const isPlaceholderInput = Array.isArray(tc.input) ? tc.input[0] === 'example_input' : tc.input === 'example_input';
        const isPlaceholderOutput = tc.output === 'example_output';
        return !(isPlaceholderInput || isPlaceholderOutput);
      });

      let hasTestCases = testCases.length > 0;

      // Trigger AI generation if no test cases are found
      if (!hasTestCases && problem && (!customTestCases || customTestCases.length === 0)) {
        try {
          const newTestCases = await generateMissingTestCases(problem.title, problem.starter_code?.javascript || problem.starter_code?.python || '');
          if (newTestCases && Array.isArray(newTestCases) && newTestCases.length > 0) {
            await supabaseAdmin.from('problems').update({ test_cases: newTestCases }).eq('id', problem.id);
            logger.info('Generated and saved test cases for problem', { title: problem.title });
            testCases = newTestCases;
            hasTestCases = true;
          }
        } catch (err) {
          console.error('Failed to generate test cases via background job', err);
        }
      }

      if (hasTestCases) {
        const starterCode = problem?.starter_code || {};
        const starterForLang = starterCode[normalizedLanguage] || starterCode.python || '';
        const problemTitle = problem?.title || problemId;
        const fnName = detectFunctionName(starterForLang, code, normalizedLanguage);
        const judgeProfile = getJudgeProfile(problemTitle, fnName);

        if (normalizedLanguage === 'python' || normalizedLanguage === 'javascript') {
          const wrappedCode = buildTestWrapper(code, normalizedLanguage, testCases, fnName, starterForLang);
          const result = await executeCode(wrappedCode, normalizedLanguage);

          if (result.success) {
            const parsed = parseTestResults(result.output);
            if (parsed) {
              const judgedResults = parsed.map((r, index) => {
                const isHidden = Boolean(testCases[index]?.hidden || testCases[index]?.is_hidden);
                const passed = !r.error && compareExpectedActual(r.expected, r.actual, judgeProfile);
                return {
                  ...r,
                  passed,
                  hidden: isHidden,
                  expected: isHidden ? '[Hidden Test Case]' : r.expected,
                  actual: isHidden ? (passed ? '[Hidden Passed]' : '[Hidden Failed]') : r.actual,
                  input: isHidden ? '[Hidden Input]' : r.input,
                  error: isHidden ? undefined : r.error,
                };
              });
              const passed = judgedResults.filter((r) => r.passed).length;
              return res.json(buildRunTestPayload({
                testResults: judgedResults,
                passed,
                total: judgedResults.length,
                executionTime: result.executionTime ?? null,
              }));
            }
          }

          // Wrapper path failed or returned unstructured output: fallback to stdin evaluation.
          const evaluated = await evaluateWithStdinCases(code, normalizedLanguage, testCases, judgeProfile);
          return res.json(buildRunTestPayload({
            testResults: evaluated.testResults,
            passed: evaluated.testsPassed,
            total: testCases.length,
            executionTime: result.executionTime,
          }));
        }

        // Non-wrapper languages: evaluate via stdin per test case.
        const evaluated = await evaluateWithStdinCases(code, normalizedLanguage, testCases, judgeProfile);
        return res.json(buildRunTestPayload({
          testResults: evaluated.testResults,
          passed: evaluated.testsPassed,
          total: testCases.length,
          executionTime: null,
        }));
      }
    }

    // Fallback: just execute the code directly
    const result = await executeCode(code, normalizedLanguage);
    res.json({
      ...result,
      status: result.success ? 'accepted' : 'error',
      fallbackMode: true
    });
  } catch (error) {
    console.error('Code execution error:', error);
    res.status(500).json({ error: 'Failed to execute code' });
  }
});

router.get('/sql/problems', optionalAuth, (_req, res) => {
  const problems = SQL_PROBLEMS.map(({ id, title, difficulty, companies, category }) => ({
    id,
    title,
    difficulty,
    companies,
    category,
  }));
  res.json({ problems });
});

router.get('/sql/problems/:id', optionalAuth, (req, res) => {
  const problem = getSQLProblemById(req.params.id);
  if (!problem) return res.status(404).json({ error: 'SQL problem not found' });
  const { id, title, description, difficulty, category, topics, hints, examples, schemaId } = problem;
  const tables = getSchemaById(schemaId)?.tables || [];
  const schema = tables.map(table => ({
    tableName: table.name,
    columns: table.columns.map(({ name, type, primaryKey }) => ({ name, type, isPrimaryKey: primaryKey })),
  }));
  return res.json({
    problem: {
      id,
      title,
      description,
      difficulty,
      category,
      topics: topics || [],
      hints: hints || [],
      examples: examples || [],
      schemaId,
      schema,
    },
  });
});

router.post('/execute', authenticateToken, codeExecutionLimiter, async (req, res) => {
  const { code, language, input = '', schemaId } = req.body;

  if (!language || typeof language !== 'string') {
    return res
      .status(400)
      .json({ success: false, output: '', error: 'Language is required', executionTime: 0 });
  }

  if (typeof code !== 'string') {
    return res
      .status(400)
      .json({ success: false, output: '', error: 'Code must be a string', executionTime: 0 });
  }

  if (!code.trim()) {
    return res
      .status(400)
      .json({ success: false, output: '', error: 'Code is required', executionTime: 0 });
  }

  if (code.length > MAX_SUBMIT_CODE_LENGTH) {
    return res.status(400).json({
      success: false,
      output: '',
      error: `Code is too large. Limit is ${MAX_SUBMIT_CODE_LENGTH} characters.`,
      executionTime: 0,
    });
  }

  try {
    const result = await executeCode(code, language, schemaId ? { schemaId } : input);
    res.json(result);
  } catch (error) {
    console.error('Code execution error:', error);
    res.status(500).json({
      success: false,
      output: '',
      error: error.message,
      executionTime: 0,
    });
  }
});

router.post('/lint', authenticateToken, codeExecutionLimiter, async (req, res) => {
  const { code, language } = req.body || {};

  if (!language || typeof language !== 'string') {
    return res.status(400).json({
      success: false,
      errors: [{ line: 1, col: 1, severity: 'error', message: 'Language is required' }],
    });
  }

  if (typeof code !== 'string') {
    return res.status(400).json({
      success: false,
      errors: [{ line: 1, col: 1, severity: 'error', message: 'Code must be a string' }],
    });
  }

  if (code.length > MAX_LINT_CODE_LENGTH) {
    return res.status(413).json({
      success: false,
      errors: [
        {
          line: 1,
          col: 1,
          severity: 'error',
          message: `Code is too large for live linting. Limit is ${MAX_LINT_CODE_LENGTH} characters.`,
        },
      ],
    });
  }

  const normalizedLanguage = normalizeLintLanguage(language);

  try {
    if (!code.trim()) {
      return res.json({ success: true, errors: [], checkedWith: 'none' });
    }

    const dangerousViolation = detectDangerousCode(code, normalizedLanguage);
    if (dangerousViolation) {
      return res.status(400).json({
        success: false,
        errors: [{ line: 1, col: 1, severity: 'error', message: dangerousViolation }],
      });
    }

    if ((normalizedLanguage === 'c' || normalizedLanguage === 'cpp') && (
      /(?:^|\n)\s*#\s*include\s*"/m.test(code) ||
      /(?:^|\n)\s*#\s*include\s*<[^>]*[\\/.]{2}[^>]*>/m.test(code)
    )) {
      return res.status(400).json({
        success: false,
        errors: [{ line: 1, col: 1, severity: 'error', message: 'Local or relative #include paths are not permitted' }],
      });
    }

    if (normalizedLanguage === 'javascript') {
      try {
        new vm.Script(code);
        return res.json({ success: true, errors: [], checkedWith: 'js-parser' });
      } catch (err) {
        const raw = String(err?.stack || err?.message || 'Syntax error');
        const lineMatch = raw.match(/<anonymous>:(\d+)(?::(\d+))?/);
        const line = lineMatch?.[1] ? Math.max(1, Number(lineMatch[1])) : 1;
        const col = lineMatch?.[2] ? Math.max(1, Number(lineMatch[2])) : 1;
        return res.json({
          success: true,
          checkedWith: 'js-parser',
          errors: [
            { line, col, severity: 'error', message: String(err?.message || 'Syntax error') },
          ],
        });
      }
    }

    if (normalizedLanguage === 'python') {
      const pythonCmd = await resolvePythonCommand();
      if (!pythonCmd) {
        return res.json({
          success: true,
          checkedWith: 'python-unavailable',
          errors: [
            {
              line: 1,
              col: 1,
              severity: 'warning',
              message: 'Python runtime not found for server lint checks',
            },
          ],
        });
      }

      const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
      const lintFile = path.join(lintDir, 'lint.py');
      try {
        await fs.promises.writeFile(lintFile, code, 'utf-8');
        await execFileAsync(pythonCmd, ['-m', 'py_compile', lintFile], {
          timeout: 8000,
          cwd: lintDir,
          env: SANDBOX_ENV,
        });
        return res.json({ success: true, errors: [], checkedWith: 'python-py-compile' });
      } catch (lintErr) {
        const stderr = lintErr?.stderr
          ? lintErr.stderr.toString()
          : lintErr?.message || 'Syntax error';
        return res.json({
          success: true,
          checkedWith: 'python-py-compile',
          errors: [extractPythonSyntaxError(stderr)],
        });
      } finally {
        try {
          await fs.promises.rm(lintDir, { recursive: true, force: true });
        } catch (cleanupErr) {
          logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
        }
      }
    }

    if (normalizedLanguage === 'c') {
      const cCmd = await resolveCommand(['gcc', 'clang', 'C:\\Program Files\\LLVM\\bin\\clang.exe']);
      if (!cCmd) {
        return res.json({
          success: true,
          checkedWith: 'c-unavailable',
          errors: [
            {
              line: 1,
              col: 1,
              severity: 'warning',
              message: 'C compiler not found for server lint checks',
            },
          ],
        });
      }

      const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
      const lintFile = path.join(lintDir, 'lint.c');
      try {
        await fs.promises.writeFile(lintFile, code, 'utf-8');
        await execFileAsync(cCmd, ['-fsyntax-only', lintFile], {
          timeout: 8000,
          cwd: lintDir,
          env: SANDBOX_ENV,
        });
        return res.json({ success: true, errors: [], checkedWith: 'c-compiler' });
      } catch (lintErr) {
        const stderr = lintErr?.stderr
          ? lintErr.stderr.toString()
          : lintErr?.message || 'C syntax error';
        return res.json({
          success: true,
          checkedWith: 'c-compiler',
          errors: extractCompilerSyntaxErrors(stderr, 'C syntax error'),
        });
      } finally {
        try {
          await fs.promises.rm(lintDir, { recursive: true, force: true });
        } catch (cleanupErr) {
          logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
        }
      }
    }

    if (normalizedLanguage === 'cpp') {
      const cppCmd = await resolveCommand([
        'g++',
        'clang++',
        'C:\\Program Files\\LLVM\\bin\\clang++.exe',
      ]);
      if (!cppCmd) {
        return res.json({
          success: true,
          checkedWith: 'cpp-unavailable',
          errors: [
            {
              line: 1,
              col: 1,
              severity: 'warning',
              message: 'C++ compiler not found for server lint checks',
            },
          ],
        });
      }

      const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
      const lintFile = path.join(lintDir, 'lint.cpp');
      try {
        await fs.promises.writeFile(lintFile, code, 'utf-8');
        await execFileAsync(cppCmd, ['-fsyntax-only', lintFile], {
          timeout: 8000,
          cwd: lintDir,
          env: SANDBOX_ENV,
        });
        return res.json({ success: true, errors: [], checkedWith: 'cpp-compiler' });
      } catch (lintErr) {
        const stderr = lintErr?.stderr
          ? lintErr.stderr.toString()
          : lintErr?.message || 'C++ syntax error';
        return res.json({
          success: true,
          checkedWith: 'cpp-compiler',
          errors: extractCompilerSyntaxErrors(stderr, 'C++ syntax error'),
        });
      } finally {
        try {
          await fs.promises.rm(lintDir, { recursive: true, force: true });
        } catch (cleanupErr) {
          logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
        }
      }
    }

    if (normalizedLanguage === 'java') {
      const javacCmd = await resolveCommand(['javac']);
      if (!javacCmd) {
        return res.json({
          success: true,
          checkedWith: 'java-unavailable',
          errors: [
            {
              line: 1,
              col: 1,
              severity: 'warning',
              message: 'Java compiler not found for server lint checks',
            },
          ],
        });
      }

      const classMatch = code.match(/public\s+class\s+(\w+)/);
      const className = classMatch?.[1] || 'Main';
      const lintDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'preploop-lint-'));
      const generatedClassName = `${className}_${Date.now()}`;
      const lintFile = path.join(lintDir, `${generatedClassName}.java`);

      // Keep public class name aligned with filename to avoid false mismatch errors.
      const adjustedCode = classMatch?.[1]
        ? code.replace(/public\s+class\s+\w+/, `public class ${generatedClassName}`)
        : code;

      try {
        await fs.promises.writeFile(lintFile, adjustedCode, 'utf-8');
        await execFileAsync(javacCmd, [lintFile], {
          timeout: 10000,
          cwd: lintDir,
          env: SANDBOX_ENV,
        });
        return res.json({ success: true, errors: [], checkedWith: 'javac' });
      } catch (lintErr) {
        const stderr = lintErr?.stderr
          ? lintErr.stderr.toString()
          : lintErr?.message || 'Java syntax error';
        return res.json({
          success: true,
          checkedWith: 'javac',
          errors: extractCompilerSyntaxErrors(stderr, 'Java syntax error'),
        });
      } finally {
        try {
          await fs.promises.rm(lintDir, { recursive: true, force: true });
        } catch (cleanupErr) {
          logger.debug('Failed to remove syntax lint temp dir', { lintDir, error: cleanupErr?.message });
        }
      }
    }

    return res.json({ success: true, checkedWith: 'unsupported', errors: [] });
  } catch (error) {
    console.error('Code lint error:', error);
    return res.status(500).json({
      success: false,
      errors: [
        { line: 1, col: 1, severity: 'error', message: error.message || 'Failed to lint code' },
      ],
    });
  }
});

router.get('/snippets', authenticateToken, async (req, res) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('code_snippets')
      .select('*')
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) throw error;
    res.json({ snippets: data || [] });
  } catch (error) {
    console.error('Error fetching snippets:', error);
    res.status(500).json({ error: 'Failed to fetch snippets' });
  }
});

router.post('/snippets', authenticateToken, async (req, res) => {
  try {
    const name = String(req.body?.name || '')
      .trim()
      .slice(0, 200);
    const code = String(req.body?.code || '')
      .trim()
      .slice(0, 50000);
    const language = String(req.body?.language || '')
      .trim()
      .slice(0, 50);
    if (!name) return res.status(400).json({ error: 'Snippet name is required' });
    if (!code) return res.status(400).json({ error: 'Snippet code is required' });
    if (!language) return res.status(400).json({ error: 'Language is required' });
    const { data, error } = await supabaseAdmin
      .from('code_snippets')
      .insert({ user_id: req.user.id, name, code, language })
      .select()
      .single();

    if (error) throw error;
    res.json({ snippet: data });
  } catch (error) {
    console.error('Error saving snippet:', error);
    res.status(500).json({ error: 'Failed to save snippet' });
  }
});

// Get all 425 problems with optional filters
router.get('/all-problems', optionalAuth, (req, res) => {
  try {
    const { pattern, difficulty, company, search } = req.query;

    let filteredProblems = [...all425Problems];

    if (pattern && pattern !== 'all') {
      filteredProblems = filteredProblems.filter((p) => p.pattern === pattern);
    }

    if (difficulty && difficulty !== 'all') {
      filteredProblems = filteredProblems.filter((p) => p.difficulty === difficulty);
    }

    if (company && company !== 'all') {
      filteredProblems = filteredProblems.filter((p) => p.companies?.includes(company));
    }

    if (typeof search === 'string' && search.trim()) {
      const searchLower = search.trim().toLowerCase();
      filteredProblems = filteredProblems.filter((p) =>
        p.title.toLowerCase().includes(searchLower)
      );
    }

    res.json({
      problems: filteredProblems,
      total: all425Problems.length,
      filtered: filteredProblems.length,
    });
  } catch (error) {
    console.error('Error fetching all problems:', error);
    res.status(500).json({ error: 'Failed to fetch problems' });
  }
});

router.get('/statistics', optionalAuth, (req, res) => {
  try {
    const stats = getStatistics();
    res.json(stats);
  } catch (error) {
    console.error('Error fetching statistics:', error);
    res.status(500).json({ error: 'Failed to fetch statistics' });
  }
});

router.get('/patterns-list', optionalAuth, (req, res) => {
  try {
    const patterns = getAllPatterns();
    res.json({ patterns });
  } catch (error) {
    console.error('Error fetching patterns:', error);
    res.status(500).json({ error: 'Failed to fetch patterns' });
  }
});

router.get('/companies-list', optionalAuth, (req, res) => {
  try {
    const companies = getAllCompanies();
    res.json({ companies });
  } catch (error) {
    console.error('Error fetching companies:', error);
    res.status(500).json({ error: 'Failed to fetch companies' });
  }
});

export function selectTimedSessionProblems({
  problems = [],
  count = 5,
  isWeakAreaMode = false,
  userProgressRows = [],
  submissionRows = [],
  randomInt = (max) => crypto.randomInt(max),
} = {}) {
  const pool = Array.isArray(problems) ? problems : [];
  if (pool.length === 0) return [];

  const shuffleInPlace = (items) => {
    const copy = [...items];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = randomInt(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  if (!isWeakAreaMode) {
    return shuffleInPlace(pool).slice(0, count);
  }

  const progressByProblem = new Map();
  (userProgressRows || []).forEach((row) => {
    if (!row?.problem_id) return;
    progressByProblem.set(String(row.problem_id), row);
  });

  const subStatsByProblem = new Map();
  (submissionRows || []).forEach((sub) => {
    if (!sub?.problem_id) return;
    const key = String(sub.problem_id);
    const entry = subStatsByProblem.get(key) || { failed: 0, accepted: 0 };
    if (sub.status === 'accepted') entry.accepted += 1;
    else entry.failed += 1;
    subStatsByProblem.set(key, entry);
  });

  const patternStats = new Map();
  const problemPatternMap = new Map();
  pool.forEach((p) => {
    if (p?.id !== null && p?.id !== undefined && p?.pattern_id !== null && p?.pattern_id !== undefined) {
      problemPatternMap.set(String(p.id), String(p.pattern_id));
    }
  });

  progressByProblem.forEach((row, pid) => {
    const patternId = problemPatternMap.get(pid);
    if (!patternId) return;
    const stat = patternStats.get(patternId) || { weakSignals: 0, solved: 0 };
    if (row.status === 'solved') {
      stat.solved += 1;
    } else {
      stat.weakSignals += Math.max(1, Number(row.attempts) || 1);
    }
    patternStats.set(patternId, stat);
  });

  subStatsByProblem.forEach((subStat, pid) => {
    const patternId = problemPatternMap.get(pid);
    if (!patternId) return;
    const stat = patternStats.get(patternId) || { weakSignals: 0, solved: 0 };
    stat.weakSignals += subStat.failed;
    patternStats.set(patternId, stat);
  });

  const attemptedOrFailed = [];
  const weakPatternUnsolved = [];
  const otherUnsolved = [];
  const solvedFallback = [];

  shuffleInPlace(pool).forEach((problem) => {
    const pid = String(problem.id);
    const progress = progressByProblem.get(pid);
    const subStat = subStatsByProblem.get(pid) || { failed: 0, accepted: 0 };
    const isSolved = progress?.status === 'solved';
    const hasFailedOrAttempted =
      (!isSolved && progress && progress.status) || (!isSolved && subStat.failed > 0);

    if (hasFailedOrAttempted) {
      const score = (Number(progress?.attempts) || 0) + subStat.failed * 2;
      attemptedOrFailed.push({ problem, score });
      return;
    }

    if (!isSolved) {
      const patternId = problem.pattern_id !== null && problem.pattern_id !== undefined
        ? String(problem.pattern_id)
        : null;
      const pStat = patternId ? patternStats.get(patternId) : null;
      if (pStat && pStat.weakSignals > 0) {
        weakPatternUnsolved.push({ problem, score: pStat.weakSignals });
      } else {
        otherUnsolved.push(problem);
      }
      return;
    }

    const struggleScore = (Number(progress?.attempts) || 1) + subStat.failed * 2;
    solvedFallback.push({ problem, score: struggleScore });
  });

  attemptedOrFailed.sort((a, b) => b.score - a.score);
  weakPatternUnsolved.sort((a, b) => b.score - a.score);
  solvedFallback.sort((a, b) => b.score - a.score);

  return [
    ...attemptedOrFailed.map((entry) => entry.problem),
    ...weakPatternUnsolved.map((entry) => entry.problem),
    ...otherUnsolved,
    ...solvedFallback.map((entry) => entry.problem),
  ].slice(0, count);
}

// Timed practice session
router.post('/timed-session', authenticateToken, async (req, res) => {
  try {
    const { difficulty, duration, count, mode, focus } = req.body || {};
    const parsedCount = Math.min(50, Math.max(1, parseInt(count, 10) || 5));
    const parsedDuration = Math.min(180, Math.max(5, parseInt(duration, 10) || 30));
    const isWeakAreaMode = mode === 'last-day' || focus === 'weak-areas';

    // Fetch problems matching difficulty (include pattern name when relation is available)
    const runProblemQuery = (withPatternJoin) => {
      let query = supabaseAdmin
        .from('problems')
        .select(withPatternJoin ? 'id, title, difficulty, pattern_id, patterns(name)' : 'id, title, difficulty, pattern_id')
        .order('id');

      if (difficulty && difficulty !== 'all') {
        query = query.eq('difficulty', difficulty);
      }

      return query;
    };

    let { data: problems, error } = await runProblemQuery(true);
    if (error && isSchemaMissingError(error)) {
      ({ data: problems, error } = await runProblemQuery(false));
    }
    if (error) throw error;

    const normalizedProblems = (problems || []).map((problem) => ({
      ...problem,
      pattern: problem.pattern || problem.patterns?.name || null,
      patterns: undefined,
    }));

    let userProgressRows = [];
    let submissionRows = [];
    if (isWeakAreaMode && req.user?.id) {
      const [progressRes, submissionsRes] = await Promise.all([
        supabaseAdmin
          .from('user_progress')
          .select('problem_id, status, attempts, last_attempt')
          .eq('user_id', req.user.id),
        supabaseAdmin
          .from('submissions')
          .select('problem_id, status')
          .eq('user_id', req.user.id)
          .order('submitted_at', { ascending: false })
          .limit(200),
      ]);
      if (!progressRes?.error && Array.isArray(progressRes?.data)) {
        userProgressRows = progressRes.data;
      }
      if (!submissionsRes?.error && Array.isArray(submissionsRes?.data)) {
        submissionRows = submissionsRes.data;
      }
    }

    const selected = selectTimedSessionProblems({
      problems: normalizedProblems,
      count: parsedCount,
      isWeakAreaMode,
      userProgressRows,
      submissionRows,
    });

    if (selected.length === 0) {
      return res.status(404).json({
        error: 'No practice problems are available right now.',
      });
    }

    res.json({
      sessionId: `timed_${Date.now()}`,
      problems: selected,
      duration: parsedDuration,
      timeMinutes: parsedDuration,
      mode: mode || 'custom',
      selectionStrategy: isWeakAreaMode ? 'weak-areas' : 'random',
      startedAt: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Timed session error:', error);
    res.status(500).json({ error: 'Failed to create timed session' });
  }
});

router.post('/execute-batch', authenticateToken, codeExecutionLimiter, async (req, res) => {
  const { code, language, inputs } = req.body;
  if (!code || !language || !Array.isArray(inputs)) {
    return res.status(400).json({ error: 'Missing required fields or inputs is not an array' });
  }

  if (typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ error: 'Code must be a non-empty string' });
  }

  if (typeof language !== 'string' || !language.trim()) {
    return res.status(400).json({ error: 'Language must be a non-empty string' });
  }

  if (code.length > MAX_SUBMIT_CODE_LENGTH) {
    return res.status(400).json({ error: `Code is too large. Limit is ${MAX_SUBMIT_CODE_LENGTH} characters.` });
  }

  if (inputs.length > MAX_BATCH_INPUTS) {
    return res.status(400).json({ error: `Batch input size exceeds maximum limit of ${MAX_BATCH_INPUTS}` });
  }

  try {
    const MAX_BATCH_CONCURRENCY = 3;
    const results = new Array(inputs.length);
    let nextIndex = 0;
    const workerCount = Math.min(MAX_BATCH_CONCURRENCY, inputs.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (nextIndex < inputs.length) {
          const idx = nextIndex++;
          results[idx] = await executeCode(code, language, inputs[idx]);
        }
      })
    );
    res.json({ success: true, results });
  } catch (error) {
    console.error('Batch execute error:', error);
    res.status(500).json({ error: 'Failed to execute batch' });
  }
});

export default router;
