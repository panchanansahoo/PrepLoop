import { supabaseAdmin } from '../db/supabaseClient.js';
import { getRedisClient } from '../config/redis.ts';
import { applyCoinTransaction } from '../utils/coinTransactions.js';
import { buildTestWrapper, executeCode, parseTestResults } from '../utils/executeCode.js';
import { createLogger } from '../utils/structuredLogger.js';

const logger = createLogger('weekly-contest');

export interface ContestTestCase {
  input: any[];
  output: any;
}

export interface ContestProblem {
  id: string;
  title: string;
  difficulty: 'easy' | 'medium' | 'hard';
  points: number;
  fnName?: string;
  prompt: string;
  expectedKeywords?: string[];
  starterCode: string;
  testCases?: ContestTestCase[];
}

export interface ContestSubmissionRecord {
  contestId: string;
  userId: string;
  username: string;
  score: number;
  problemsSolved: number;
  timeTakenSeconds: number;
  finishedAt: string;
}

const memoryLeaderboard = new Map<string, ContestSubmissionRecord[]>();
const contestStartTimes = new Map<string, number>();
const MAX_MEMORY_START_TIMES = 5000;

function pruneStartTimesIfNeeded() {
  if (contestStartTimes.size < MAX_MEMORY_START_TIMES) return;
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const [k, ts] of contestStartTimes.entries()) {
    if (ts < cutoff) contestStartTimes.delete(k);
  }
  while (contestStartTimes.size >= MAX_MEMORY_START_TIMES) {
    const oldest = contestStartTimes.keys().next().value;
    if (!oldest) break;
    contestStartTimes.delete(oldest);
  }
}

export async function recordContestStart(contestId: string, userId: string): Promise<number> {
  const active = getActiveWeeklyContest();
  if (!contestId || contestId !== active.id) {
    const err: any = new Error('Contest is not active or does not exist');
    err.statusCode = 400;
    throw err;
  }

  const key = `${contestId}:${userId}`;
  const redisKey = `contest_start:${contestId}:${userId}`;
  const ttlSeconds = active.durationMinutes * 60 + 3600;
  const now = Date.now();

  // Check Redis first so restarts do not reset start times
  const redis = getRedisClient();
  if (redis) {
    try {
      const existing = await redis.get(redisKey);
      if (existing) {
        const parsed = Number(existing);
        if (Number.isFinite(parsed) && parsed > 0) {
          contestStartTimes.set(key, parsed);
          return parsed;
        }
      }
      await redis.set(redisKey, String(now), { EX: ttlSeconds, NX: true });
      const confirmed = await redis.get(redisKey);
      const ts = confirmed ? Number(confirmed) || now : now;
      pruneStartTimesIfNeeded();
      contestStartTimes.set(key, ts);
      return ts;
    } catch (redisErr: any) {
      logger.debug('Redis contest start fallback to DB/memory', { error: redisErr?.message });
    }
  }

  // Try optional DB persistence in weekly_contest_participants if present
  try {
    const { data: existingRow, error: selectErr } = await supabaseAdmin
      .from('weekly_contest_participants')
      .select('started_at')
      .eq('contest_id', contestId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!selectErr && existingRow?.started_at) {
      const ts = new Date(existingRow.started_at).getTime();
      if (Number.isFinite(ts) && ts > 0) {
        pruneStartTimesIfNeeded();
        contestStartTimes.set(key, ts);
        return ts;
      }
    }

    if (!selectErr) {
      await supabaseAdmin.from('weekly_contest_participants').upsert(
        { contest_id: contestId, user_id: userId, started_at: new Date(now).toISOString() },
        { onConflict: 'contest_id,user_id', ignoreDuplicates: true }
      );
    }
  } catch {
    // Table optional; fallback to memory map
  }

  if (!contestStartTimes.has(key)) {
    pruneStartTimesIfNeeded();
    contestStartTimes.set(key, now);
  }
  return contestStartTimes.get(key)!;
}

async function getPersistedContestStart(contestId: string, userId: string): Promise<number | null> {
  const key = `${contestId}:${userId}`;
  const redisKey = `contest_start:${contestId}:${userId}`;

  const redis = getRedisClient();
  if (redis) {
    try {
      const val = await redis.get(redisKey);
      const parsed = val ? Number(val) : NaN;
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } catch { /* fallback */ }
  }

  try {
    const { data, error } = await supabaseAdmin
      .from('weekly_contest_participants')
      .select('started_at')
      .eq('contest_id', contestId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!error && data?.started_at) {
      const parsed = new Date(data.started_at).getTime();
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  } catch { /* fallback */ }

  return contestStartTimes.get(key) ?? null;
}

function getIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `weekly-${d.getUTCFullYear()}-w${String(weekNo).padStart(2, '0')}`;
}

export function getActiveWeeklyContest(now = new Date(), stripKeywords = false) {
  const contestId = getIsoWeekKey(now);
  const utcDay = now.getUTCDay() || 7; // Monday = 1 .. Sunday = 7
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (utcDay - 1), 0, 0, 0, 0));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (utcDay - 1) + 6, 23, 59, 59, 999));

  const rawProblems: ContestProblem[] = [
    {
      id: 'p1-two-sum-window',
      title: 'Subarray Target Window',
      difficulty: 'easy',
      points: 100,
      fnName: 'hasSubarraySum',
      prompt: 'Given an integer array nums and target k, return true if any contiguous subarray sums to k.',
      expectedKeywords: ['map', 'prefix', 'sum', 'has', 'set'],
      starterCode: 'function hasSubarraySum(nums, k) {\n  // Your O(n) solution\n}',
      testCases: [
        { input: [[1, 2, 3, 4], 5], output: true },
        { input: [[1, 2, 3], 7], output: false },
        { input: [[-1, 2, 3, -2], 4], output: true },
        { input: [[0, 0], 0], output: true },
      ],
    },
    {
      id: 'p2-lru-ttl',
      title: 'Rate-Limited LRU Cache',
      difficulty: 'medium',
      points: 200,
      fnName: 'TimedLRUCache',
      prompt: 'Design an O(1) get/put LRU cache that also expires keys older than ttlMs.',
      expectedKeywords: ['map', 'delete', 'set', 'ttl', 'capacity'],
      starterCode: 'class TimedLRUCache {\n  constructor(capacity, ttlMs) {}\n  get(key) {}\n  put(key, value) {}\n}',
      testCases: [
        { input: ['basic_lru_eviction'], output: [10, -1, 20] },
        { input: ['ttl_expiry'], output: [99, -1] },
      ],
    },
    {
      id: 'p3-dag-scheduler',
      title: 'Parallel Task DAG Scheduler',
      difficulty: 'hard',
      points: 300,
      fnName: 'minCompletionTime',
      prompt: 'Compute minimum total completion time for N tasks with durations and prerequisite edges.',
      expectedKeywords: ['indegree', 'queue', 'topo', 'dp', 'max'],
      starterCode: 'function minCompletionTime(durations, edges) {\n  // Topological DP\n}',
      testCases: [
        { input: [[3, 2, 5], [[0, 2], [1, 2]]], output: 8 },
        { input: [[4, 1, 2], []], output: 4 },
        { input: [[2, 3, 4, 1], [[0, 1], [1, 2], [2, 3]]], output: 10 },
      ],
    },
  ];

  const problems = stripKeywords
    ? rawProblems.map(({ expectedKeywords: _kw, testCases: _tc, ...rest }) => rest as ContestProblem)
    : rawProblems;

  return {
    id: contestId,
    title: `PrepLoop Weekly DSA Contest (${contestId.toUpperCase()})`,
    description: '90-minute timed contest with 3 curated problems (Easy / Medium / Hard).',
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    durationMinutes: 90,
    prizes: {
      top3: '1 month Pro free',
      finisherCoins: 50,
    },
    problems,
  };
}

function buildTimedLruHarness(userCode: string, language: 'javascript' | 'python'): string {
  if (language === 'python') {
    return `${userCode}
import json
__results = []
try:
    cache = TimedLRUCache(2, 1000)
    cache.put('a', 10)
    cache.put('b', 20)
    v1 = cache.get('a')
    cache.put('c', 30)
    v2 = cache.get('b')
    v3 = cache.get('a')
    __results.append({'passed': v1 == 10 and v2 in (-1, None) and v3 == 10})
except Exception as e:
    __results.append({'passed': False, 'error': str(e)})
print('__TEST_RESULTS__' + json.dumps(__results))
`;
  }

  return `${userCode}
const __results = [];
const __realDateNow = Date.now;
try {
  let __now = 10000;
  Date.now = () => __now;
  const cache = new TimedLRUCache(2, 100);
  cache.put('a', 10);
  cache.put('b', 20);
  const v1 = cache.get('a');
  cache.put('c', 30);
  const evicted = cache.get('b');
  const kept = cache.get('a');
  __results.push({ passed: v1 === 10 && (evicted === -1 || evicted === undefined || evicted === null) && kept === 10 });

  const ttlCache = new TimedLRUCache(2, 50);
  ttlCache.put('k', 99);
  const beforeExp = ttlCache.get('k');
  __now += 100;
  const afterExp = ttlCache.get('k');
  __results.push({ passed: beforeExp === 99 && (afterExp === -1 || afterExp === undefined || afterExp === null) });
} catch (e) {
  __results.push({ passed: false, error: e.message });
} finally {
  Date.now = __realDateNow;
}
console.log('__TEST_RESULTS__' + JSON.stringify(__results));
`;
}

export function gradeContestAnswers(
  problems: ContestProblem[],
  answers: Record<string, string>
): { score: number; problemsSolved: number } {
  let score = 0;
  let problemsSolved = 0;

  for (const problem of problems) {
    const code = String(answers?.[problem.id] || '').trim();
    if (code.length < 20) continue;
    const lower = code.toLowerCase();
    const keywords = problem.expectedKeywords || [];
    const hits = keywords.filter((kw) => lower.includes(kw)).length;
    if (hits >= 2) {
      problemsSolved += 1;
      score += problem.points;
    }
  }

  return { score, problemsSolved };
}

export async function gradeContestWithExecution(
  problems: ContestProblem[],
  answers: Record<string, string>,
  language: string = 'javascript'
): Promise<{ score: number; problemsSolved: number }> {
  const normalizedLang = String(language || 'javascript').toLowerCase() === 'python' ? 'python' : 'javascript';
  let score = 0;
  let problemsSolved = 0;

  for (const problem of problems) {
    const code = String(answers?.[problem.id] || '').trim();
    if (code.length < 15) continue;
    const testCases = problem.testCases || [];
    if (testCases.length === 0) continue;

    let wrappedCode: string;
    if (problem.id === 'p2-lru-ttl') {
      wrappedCode = buildTimedLruHarness(code, normalizedLang);
    } else {
      wrappedCode = buildTestWrapper(
        code,
        normalizedLang,
        testCases,
        problem.fnName || 'solve',
        problem.starterCode || ''
      );
    }

    const execResult = await executeCode(wrappedCode, normalizedLang, { timeout: 3000 });
    if (!execResult?.success) continue;

    const parsed = parseTestResults(execResult.output || '');
    if (!Array.isArray(parsed) || parsed.length !== testCases.length) continue;

    if (parsed.every((r: any) => Boolean(r?.passed))) {
      problemsSolved += 1;
      score += problem.points;
    }
  }

  return { score, problemsSolved };
}

export async function getWeeklyContestLeaderboard(contestId: string): Promise<ContestSubmissionRecord[]> {
  let rows: ContestSubmissionRecord[] = [];
  try {
    const { data, error } = await supabaseAdmin
      .from('weekly_contest_submissions')
      .select('contest_id, user_id, username, score, problems_solved, time_taken_seconds, finished_at')
      .eq('contest_id', contestId)
      .order('score', { ascending: false })
      .order('time_taken_seconds', { ascending: true })
      .limit(100);

    if (!error && Array.isArray(data)) {
      rows = data.map((r: any) => ({
        contestId: r.contest_id,
        userId: r.user_id,
        username: r.username || 'Candidate',
        score: Number(r.score || 0),
        problemsSolved: Number(r.problems_solved || 0),
        timeTakenSeconds: Number(r.time_taken_seconds || 0),
        finishedAt: r.finished_at,
      }));
    }
  } catch (err: any) {
    logger.debug('Weekly contest leaderboard query skipped; using memory store', { error: err.message });
  }

  if (rows.length === 0) {
    rows = [...(memoryLeaderboard.get(contestId) || [])];
  }

  rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.timeTakenSeconds - b.timeTakenSeconds;
  });

  return rows;
}

export async function submitWeeklyContest({
  contestId,
  userId,
  username = 'Candidate',
  answers,
  language = 'javascript',
}: {
  contestId: string;
  userId: string;
  username?: string;
  answers: Record<string, string>;
  timeTakenSeconds?: number;
  language?: string;
}) {
  const contest = getActiveWeeklyContest();
  if (!contestId || contestId !== contest.id) {
    const err: any = new Error('Contest is not active or does not exist');
    err.statusCode = 400;
    throw err;
  }
  const targetId = contest.id;

  // Reject duplicate submissions upfront
  const existingMem = (memoryLeaderboard.get(targetId) || []).some((r) => r.userId === userId);
  if (existingMem) {
    const err: any = new Error('Already submitted for this weekly contest');
    err.statusCode = 409;
    throw err;
  }
  try {
    const { data: existingSub, error: lookupErr } = await supabaseAdmin
      .from('weekly_contest_submissions')
      .select('user_id')
      .eq('contest_id', targetId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!lookupErr && existingSub) {
      const err: any = new Error('Already submitted for this weekly contest');
      err.statusCode = 409;
      throw err;
    }
  } catch (err: any) {
    if (err?.statusCode === 409) throw err;
  }

  const { score, problemsSolved } = await gradeContestWithExecution(contest.problems, answers, language);

  const startedAtMs = await getPersistedContestStart(targetId, userId);
  const maxDurationSec = contest.durationMinutes * 60;
  const computedTime = startedAtMs
    ? Math.max(1, Math.min(maxDurationSec, Math.round((Date.now() - startedAtMs) / 1000)))
    : maxDurationSec;

  const finishedAt = new Date().toISOString();

  const record: ContestSubmissionRecord = {
    contestId: targetId,
    userId,
    username: String(username || 'Candidate').slice(0, 60),
    score,
    problemsSolved,
    timeTakenSeconds: computedTime,
    finishedAt,
  };

  let persistedToDb = false;
  try {
    await supabaseAdmin.from('weekly_contests').upsert(
      {
        id: targetId,
        title: contest.title,
        description: contest.description,
        starts_at: contest.startsAt,
        ends_at: contest.endsAt,
        duration_minutes: contest.durationMinutes,
        problems: contest.problems.map(({ testCases: _tc, expectedKeywords: _kw, ...p }) => p),
        prizes: contest.prizes,
      },
      { onConflict: 'id' }
    );

    const { error } = await supabaseAdmin.from('weekly_contest_submissions').insert({
      contest_id: targetId,
      user_id: userId,
      username: record.username,
      score: record.score,
      problems_solved: record.problemsSolved,
      time_taken_seconds: record.timeTakenSeconds,
      answers,
      finished_at: finishedAt,
    });
    if (error) {
      if (String(error.code || '') === '23505') {
        const dupErr: any = new Error('Already submitted for this weekly contest');
        dupErr.statusCode = 409;
        throw dupErr;
      }
    } else {
      persistedToDb = true;
    }
  } catch (dbErr: any) {
    if (dbErr?.statusCode === 409) throw dbErr;
    // Memory fallback below
  }

  if (!persistedToDb) {
    const list = memoryLeaderboard.get(targetId) || [];
    list.push(record);
    memoryLeaderboard.set(targetId, list);
  }

  // Award finisher coins idempotently only when at least 1 problem was verified solved
  let coinsAwarded = 0;
  if (problemsSolved > 0) {
    try {
      const coinResult: any = await applyCoinTransaction({
        userId,
        amount: contest.prizes.finisherCoins,
        type: 'earn',
        description: `Weekly Contest Finisher (${targetId})`,
        referenceKey: `contest-finisher:${targetId}:${userId}`,
      });
      if (coinResult?.applied) {
        coinsAwarded = contest.prizes.finisherCoins;
      }
    } catch (coinErr: any) {
      logger.debug('Contest finisher coin award skipped', { error: coinErr.message });
    }
  }

  const leaderboard = await getWeeklyContestLeaderboard(targetId);
  const rankIdx = leaderboard.findIndex((r) => r.userId === userId);
  const rank = rankIdx >= 0 ? rankIdx + 1 : 1;

  return {
    ...record,
    coinsAwarded,
    rank,
    totalParticipants: leaderboard.length,
    prizeEligible: rank <= 3 ? contest.prizes.top3 : `${contest.prizes.finisherCoins} coins`,
    shareCard: {
      text: `I ranked #${rank} in ${contest.title} on PrepLoop with ${score}/600 points!`,
      url: `https://preploop.me/contests/${encodeURIComponent(targetId)}`,
    },
  };
}
