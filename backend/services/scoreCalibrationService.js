/**
 * Score Calibration Service
 *
 * Tracks turn-score distributions both in-memory (fast bounded rolling window)
 * and persisted to `public.interview_telemetry_events` (`event_name = 'interview.turn.scored'`)
 * so calibration drift survives restarts and can be queried across instances.
 */
import { supabaseAdmin } from '../db/supabaseClient.js';
import { interviewTelemetryService } from './interviewTelemetryService.js';

export const SCORE_SCORED_EVENT = 'interview.turn.scored';
export const SCORE_CALIBRATION_SNAPSHOT_EVENT = 'interview.score_calibration.snapshot';
export const GLOBAL_CALIBRATION_SESSION_ID = 'global-calibration';

export function createEmptyBuckets() {
  return { '<50': 0, '50-64': 0, '65-79': 0, '80-89': 0, '>=90': 0 };
}

export function incrementBucket(buckets, score) {
  if (score < 50) buckets['<50']++;
  else if (score < 65) buckets['50-64']++;
  else if (score < 80) buckets['65-79']++;
  else if (score < 90) buckets['80-89']++;
  else buckets['>=90']++;
}

/**
 * Compute histogram & summary statistics from an array of numeric scores.
 */
export function computeScoreDistribution(scores = []) {
  const valid = (Array.isArray(scores) ? scores : []).filter(
    (s) => typeof s === 'number' && Number.isFinite(s)
  );
  const buckets = createEmptyBuckets();
  if (valid.length === 0) {
    return { totalScores: 0, buckets, avg: null, min: null, max: null };
  }

  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const score of valid) {
    sum += score;
    if (score < min) min = score;
    if (score > max) max = score;
    incrementBucket(buckets, score);
  }

  return {
    totalScores: valid.length,
    buckets,
    avg: Math.round(sum / valid.length),
    min,
    max,
  };
}

/**
 * Record a confirmed (non-estimated) turn score event in telemetry buffer.
 * Uses the existing `interview_telemetry_events` pipeline — zero extra tables needed.
 */
export function recordTurnScoreTelemetry({
  sessionId = null,
  score,
  difficultyTag = null,
  evalProvider = null,
  evalModelUsed = null,
  stage = null,
  telemetryService = interviewTelemetryService,
} = {}) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return false;
  if (!telemetryService || typeof telemetryService.logEvent !== 'function') return false;

  telemetryService.logEvent(SCORE_SCORED_EVENT, {
    sessionId: sessionId || GLOBAL_CALIBRATION_SESSION_ID,
    score,
    difficultyTag,
    evalProvider,
    evalModelUsed,
    stage,
  });
  return true;
}

/**
 * Persist a calibration snapshot event to telemetry buffer.
 */
export function recordCalibrationSnapshotTelemetry(snapshot, telemetryService = interviewTelemetryService) {
  if (!snapshot || !telemetryService || typeof telemetryService.logEvent !== 'function') return false;
  telemetryService.logEvent(SCORE_CALIBRATION_SNAPSHOT_EVENT, {
    sessionId: GLOBAL_CALIBRATION_SESSION_ID,
    ...snapshot,
  });
  return true;
}

/**
 * Query persisted turn-score telemetry events from Supabase over a lookback window
 * and aggregate them into a calibration histogram.
 * Returns null if the database client is unavailable or query fails so callers
 * can cleanly fall back to the in-memory rolling snapshot.
 */
export async function getPersistedScoreDistribution({
  supabase = supabaseAdmin,
  windowDays = 7,
  limit = 5000,
  evalProvider = null,
  difficultyTag = null,
} = {}) {
  if (!supabase || typeof supabase.from !== 'function') return null;

  const safeDays = Math.max(1, Math.min(90, Number(windowDays) || 7));
  const safeLimit = Math.max(1, Math.min(10000, Number(limit) || 5000));
  const sinceIso = new Date(Date.now() - safeDays * 24 * 60 * 60 * 1000).toISOString();

  try {
    const { data, error } = await supabase
      .from('interview_telemetry_events')
      .select('payload, created_at')
      .eq('event_name', SCORE_SCORED_EVENT)
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: false })
      .limit(safeLimit);

    if (error || !Array.isArray(data)) return null;

    const scores = [];
    const byProvider = {};
    const byDifficulty = {};

    for (const row of data) {
      const p = row?.payload || {};
      const s = Number(p.score);
      if (!Number.isFinite(s)) continue;
      if (evalProvider && p.evalProvider !== evalProvider) continue;
      if (difficultyTag && p.difficultyTag !== difficultyTag) continue;

      scores.push(s);

      const prov = p.evalProvider || 'unknown';
      if (!byProvider[prov]) byProvider[prov] = [];
      byProvider[prov].push(s);

      const diff = p.difficultyTag || 'unknown';
      if (!byDifficulty[diff]) byDifficulty[diff] = [];
      byDifficulty[diff].push(s);
    }

    const providerBreakdown = Object.fromEntries(
      Object.entries(byProvider).map(([k, list]) => [k, computeScoreDistribution(list)])
    );
    const difficultyBreakdown = Object.fromEntries(
      Object.entries(byDifficulty).map(([k, list]) => [k, computeScoreDistribution(list)])
    );

    return {
      source: 'supabase',
      windowDays: safeDays,
      since: sinceIso,
      ...computeScoreDistribution(scores),
      byProvider: providerBreakdown,
      byDifficulty: difficultyBreakdown,
    };
  } catch {
    return null;
  }
}

export default {
  SCORE_SCORED_EVENT,
  SCORE_CALIBRATION_SNAPSHOT_EVENT,
  GLOBAL_CALIBRATION_SESSION_ID,
  computeScoreDistribution,
  recordTurnScoreTelemetry,
  recordCalibrationSnapshotTelemetry,
  getPersistedScoreDistribution,
};
