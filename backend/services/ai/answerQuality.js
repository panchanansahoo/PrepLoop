/**
 * Pure answer-quality heuristic scoring & per-user problem deduplication helpers.
 * Extracted from aiService.js to keep orchestration decoupled and independently testable.
 */

// Per-user dedup: track last 30 problem IDs used to avoid repeats (Horizon 1.1)
const _userRecentProblems = new Map(); // userId -> string[]
export const DEDUP_WINDOW = 30;

export function recordUsedProblem(userId, problemId) {
  if (!userId || !problemId) return;
  const recent = _userRecentProblems.get(userId) || [];
  recent.push(problemId);
  if (recent.length > DEDUP_WINDOW) recent.shift();
  _userRecentProblems.set(userId, recent);
}

export function getRecentProblems(userId) {
  return _userRecentProblems.get(userId) || [];
}

export function clearRecentProblems(userId = null) {
  if (userId) {
    _userRecentProblems.delete(userId);
  } else {
    _userRecentProblems.clear();
  }
}

export const ANSWER_FILLERS = ['um', 'uh', 'like', 'you know', 'basically', 'literally', 'sort of', 'right'];

export const clampScore = (value) => Math.max(0, Math.min(100, Math.round(Number(value) || 0)));

export function analyzeAnswerQualityHeuristic(answer = '', question = '', interviewType = '') {
  const normalizedAnswer = String(answer || '').trim();
  const normalizedQuestion = String(question || '').trim();
  const lower = normalizedAnswer.toLowerCase();
  const normalizedType = String(interviewType || '').toLowerCase();

  if (!normalizedAnswer) {
    return {
      clarityScore: 0,
      specificityScore: 0,
      confidenceScore: 0,
      fillerCount: 0,
      needsFollowUp: true,
      followUpQuestion: normalizedQuestion
        ? `Could you answer this directly: ${normalizedQuestion}`
        : 'Could you give a specific example with the outcome?',
      rationale: 'No answer content provided.',
      source: 'heuristic',
    };
  }

  const wordCount = normalizedAnswer.split(/\s+/).filter(Boolean).length;
  const hasNumber = /\d/.test(normalizedAnswer);
  const hasResultLanguage = /(result|outcome|improved|reduced|increased|impact|delivered|launched)/i.test(normalizedAnswer);
  const hasActionLanguage = /(i built|i implemented|i designed|i migrated|i optimized|i led|i improved|i created)/i.test(normalizedAnswer);

  let fillerCount = 0;
  for (const filler of ANSWER_FILLERS) {
    const escaped = filler.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`\\b${escaped}\\b`, 'g');
    fillerCount += (lower.match(regex) || []).length;
  }

  let typeBoost = 0;
  // Reduce filler penalty for behavioral/HR — natural speech has more fillers
  const fillerPenalty = (normalizedType === 'behavioral' || normalizedType === 'hr') ? 3 : 6;
  const fillerConfPenalty = (normalizedType === 'behavioral' || normalizedType === 'hr') ? 4 : 7;

  if (normalizedType === 'dsa' || normalizedType === 'system_design' || normalizedType === 'system-design') {
    const hasComplexity = /(o\(n|o\(1\)|o\(log|time complexity|space complexity|big o|amortized)/i.test(lower);
    const hasAlgorithm = /(binary search|bfs|dfs|dynamic programming|greedy|hash map|hash table|sorting|recursion|backtrack)/i.test(lower);
    const hasTradeOff = /(trade.?off|versus|instead of|alternative|compared to|at the cost of)/i.test(lower);
    typeBoost = (hasComplexity ? 12 : 0) + (hasAlgorithm ? 8 : 0) + (hasTradeOff ? 6 : 0);
  } else if (normalizedType === 'behavioral') {
    const hasSituation = /(in that situation|the context was|we were facing|at that time|when we)/i.test(lower);
    const hasTask = /(my task was|i was responsible for|my role was|i needed to)/i.test(lower);
    const hasStarAction = /(i took the action|i decided to|i implemented|i led|i organized)/i.test(lower);
    const hasResult = /(the result was|as a result|the outcome|this led to|we achieved)/i.test(lower);
    typeBoost = (hasSituation ? 8 : 0) + (hasTask ? 6 : 0) + (hasStarAction ? 8 : 0) + (hasResult ? 10 : 0);
  } else if (normalizedType === 'hr') {
    const hasMotivation = /(passionate|excited|interested|motivated|driven|eager|love|enjoy)/i.test(lower);
    const hasFit = /(team|culture|collaboration|values|growth|learning|mentor)/i.test(lower);
    typeBoost = (hasMotivation ? 8 : 0) + (hasFit ? 8 : 0);
  }

  const clarityScore = clampScore(40 + Math.min(wordCount, 80) * 0.65 - fillerCount * fillerPenalty + typeBoost * 0.3);
  const specificityScore = clampScore((hasActionLanguage ? 45 : 20) + (hasNumber ? 30 : 0) + (hasResultLanguage ? 25 : 5) + typeBoost * 0.4);
  const confidenceScore = clampScore(50 + Math.min(wordCount, 60) * 0.5 - fillerCount * fillerConfPenalty + typeBoost * 0.3);
  const needsFollowUp = !(hasNumber && hasResultLanguage);
  const followUpQuestion = needsFollowUp
    ? (hasNumber
      ? 'What was the concrete outcome and business impact?'
      : 'Can you share a concrete example with measurable results?')
    : 'Great. Can you also describe one trade-off you considered?';

  return {
    clarityScore,
    specificityScore,
    confidenceScore,
    fillerCount,
    needsFollowUp,
    followUpQuestion,
    rationale: hasResultLanguage
      ? 'Answer includes action and result indicators.'
      : 'Answer can be improved with measurable outcomes and clearer impact.',
    source: 'heuristic',
  };
}
