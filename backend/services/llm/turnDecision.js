/**
 * Deterministic answer classification, turn-action routing, and decision-aligned
 * follow-up generation helpers extracted from llmRouter.js.
 */
import { deterministicPick } from '../../routes/company-interview/helpers.js';
import { getGenericFollowUp } from '../../utils/technicalPronunciation.js';
import { pickPregeneratedAnchorQuestion } from '../pregeneratedQuestionPicker.js';

export const FALLBACK_MICRO_REACTIONS = [
  'Makes total sense.',
  'Clear trade-off there.',
  'Understood, good context.',
  'Fair point on that approach.',
  'Got it, clear direction.',
];

// ── Answer Classification Types (Part A Section 3) ──
export const VALID_ANSWER_TYPES = [
  'strong_complete',
  'partial',
  'wrong',
  'dont_know',
  'off_topic',
  'clarification',
  'stuck_silence',
];

export function detectTradeOffsCovered(userAnswer = '', explicitFlag = false) {
  if (explicitFlag) return true;
  return /\b(trade-?offs?|pros?\s+and\s+cons?|versus|\bvs\.?\b|compared\s+to|downside|drawback|space\s+complexity|time\s+complexity|O\([1nlog\s]+\))\b/i.test(String(userAnswer || ''));
}

export function extractSpecificClaimFromAnswer(userAnswer = '') {
  const text = String(userAnswer || '');
  if (!text.trim()) return '';
  const patterns = [
    /\b(hash\s*map|hashmap|hash\s*table|linked\s+list|doubly\s+linked\s+list|binary\s+search|two[-\s]pointer|sliding\s+window|dynamic\s+programming|min[-\s]?heap|max[-\s]?heap|priority\s+queue|b[-\s]?tree|trie|lru\s+cache)\b/i,
    /\b(redis|kafka|postgres(?:ql)?|mysql|mongodb|cassandra|dynamodb|graphql|grpc|websocket|rest\s*api|microservices?|monolith|kubernetes|docker|load\s+balancer|read\s+replica|sharding|consistent\s+hashing|circuit\s+breaker|rate\s+limiter|token\s+bucket|singleflight|saga\s+pattern|two[-\s]phase\s+commit|optimistic\s+locking|acid|cap\s+theorem|indexing|eviction|ttl)\b/i,
    /\b(react|redux|zustand|node\.?js|typescript|python|java|async\/await|event\s+loop|virtual\s+dom|memoization|star\s+method)\b/i,
  ];
  for (const rx of patterns) {
    const match = text.match(rx);
    if (match?.[0]) return match[0];
  }
  return '';
}

export function isTradeOffFocusArea(focusArea = '') {
  return /trade[-\s]?off|compare|comparison|alternative|pros?\s*(?:&|and)\s*cons?/i.test(String(focusArea || ''));
}

export function detectDeterministicAnswerType(userAnswer = '', _previousQuestion = '', options = {}) {
  const explicitType = options?.answerType || options?.explicitAnswerType;
  if (explicitType && [...VALID_ANSWER_TYPES, 'skipped', 'timed_out', 'code_only', 'repeated', 'verbose_shallow', 'needs_translation'].includes(String(explicitType))) {
    return String(explicitType);
  }
  if (options?.meta?.submissionType === 'voluntary_skip' || options?.isSkipped) {
    return 'skipped';
  }
  if (options?.meta?.submissionType === 'timeout_partial') {
    return 'timed_out';
  }
  const text = String(userAnswer || '').trim();
  const code = String(options?.code || '').trim();
  if ((!text || text === '[Code submitted]' || text === 'I do not have a response to this question.') && code.length > 0) {
    return 'code_only';
  }
  if (
    !text ||
    text.length < 5 ||
    /^(\.|\?|-|uh|um|umm|\s)+$/i.test(text) ||
    /^(?:i am|i'm|uh|um)\s*[.\s]*(?:uh|um|umm)*$/i.test(text) ||
    text === 'I do not have a response to this question.'
  ) {
    return 'stuck_silence';
  }
  const lower = text.toLowerCase();
  if (
    /^(?:could you|can you|can we|are we|should this|does the|can it|do you mean|what do you mean|would you|repeat|please clarify)\b/i.test(lower) ||
    (lower.endsWith('?') && lower.length < 90 && !lower.includes('because'))
  ) {
    return 'clarification';
  }
  if (
    /\b(?:i don'?t know|not sure|no idea|haven'?t used|don'?t remember|can'?t recall|no clue|not familiar|haven'?t implemented|blanking on|drawing a blank)\b/i.test(lower)
  ) {
    return 'dont_know';
  }
  if (
    /\b(?:hiking|crypto|bitcoin|ethereum|laptop battery|professor was|vacation|weather|pizza|football|soccer|basketball|sports score|favorite movie|weekend trip|restaurant)\b/i.test(lower) &&
    !/\b(?:algorithm|database|cache|redis|postgres|query|index|latency|throughput|tree|graph|system|api|code|project|team)\b/i.test(lower)
  ) {
    return 'off_topic';
  }
  if (
    /\b(?:unsorted.*o\(1\)|o\(1\).*unsorted|hash map.*ascending sorted|get requests are never idempotent|delete messages immediately as soon as one consumer reads|udp is used when packet ordering is required|distributes javascript execution threads|secondary indexes always speeds up|strictly volatile ram-only|atomic writes for all 64-bit|queues?\s+(?:is|are)\s+(?:a\s+)?lifo|stacks?\s+(?:is|are)\s+(?:a\s+)?fifo|binary\s+search.*o\(n\^2\))\b/i.test(lower)
  ) {
    return 'wrong';
  }
  // Require actual explanation substance (>=18 words or >=90 chars) so bare buzzword drops stay 'partial' and trigger probing
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const hasSubstance = wordCount >= 18 || text.length >= 90;
  if (
    hasSubstance && (
      /\b(?:base62|singleflight|xfetch|confluent schema registry|avro|protobuf|eviction|ttl|circuit breaker|two-phase commit|saga pattern|compensating|token bucket|lua scripts|median-of-three|partitioned.*customer id)\b/i.test(lower) ||
      (text.length > 100 && /\b(?:trade-?offs?|mitigate|consistency|latency|worst case|partitioned|pros\s+and\s+cons|time\s+complexity|space\s+complexity)\b/i.test(lower))
    )
  ) {
    return 'strong_complete';
  }
  return 'partial';
}

export function normalizeAnswerType(val, userAnswer = '', previousQuestion = '', options = {}) {
  const norm = String(val || '').toLowerCase().trim();
  const extendedValid = [...VALID_ANSWER_TYPES, 'skipped', 'timed_out', 'code_only', 'repeated', 'verbose_shallow', 'needs_translation'];
  if (extendedValid.includes(norm)) return norm;
  return detectDeterministicAnswerType(userAnswer, previousQuestion, options);
}

export function decideNextTurnAction({
  topicFollowUpCount = 0,
  answerType = 'partial',
  isLastQuestion = false,
  tradeOffsCovered = false,
} = {}) {
  if (isLastQuestion) {
    return {
      action: 'complete',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: false,
      neutralReaction: false,
    };
  }

  if (answerType === 'skipped') {
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: true,
      neutralReaction: false,
    };
  }

  if (answerType === 'timed_out') {
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: true,
      noScore: true,
      neutralReaction: true,
    };
  }

  if (answerType === 'code_only') {
    if (topicFollowUpCount < 1) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: false,
        noScore: false,
        neutralReaction: false,
        promptCue: 'Walk me through what this code does.',
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: false,
      neutralReaction: false,
    };
  }

  if (answerType === 'repeated') {
    if (topicFollowUpCount < 1) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: true,
        noScore: false,
        neutralReaction: true,
        promptCue: 'You mentioned that earlier — can you share another angle or trade-off?',
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: true,
      noScore: false,
      neutralReaction: true,
    };
  }

  if (answerType === 'clarification') {
    return {
      action: 'clarification_response',
      nextTopicFollowUpCount: topicFollowUpCount,
      needsRedirect: false,
      noScore: true,
      neutralReaction: false,
    };
  }

  if (answerType === 'dont_know' || answerType === 'off_topic') {
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: true,
      noScore: false,
      neutralReaction: true,
    };
  }

  if (answerType === 'wrong') {
    if (topicFollowUpCount < 1) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: false,
        noScore: false,
        neutralReaction: true,
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: false,
      neutralReaction: true,
    };
  }

  if (answerType === 'stuck_silence') {
    if (topicFollowUpCount < 1) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: false,
        noScore: false,
        neutralReaction: false,
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: false,
      neutralReaction: false,
    };
  }

  if (answerType === 'verbose_shallow') {
    if (topicFollowUpCount < 1) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: true,
        noScore: false,
        neutralReaction: true,
        promptCue: 'Can you focus specifically on the concrete technical implementation and trade-offs?',
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: true,
      noScore: false,
      neutralReaction: true,
    };
  }

  if (answerType === 'needs_translation') {
    return {
      action: 'follow_up',
      nextTopicFollowUpCount: topicFollowUpCount,
      needsRedirect: true,
      noScore: true,
      neutralReaction: true,
      promptCue: 'Please respond in English so we can evaluate your response.',
    };
  }

  if (answerType === 'strong_complete') {
    const cap = tradeOffsCovered ? 0 : 1;
    if (topicFollowUpCount < cap) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: false,
        noScore: false,
        neutralReaction: false,
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: false,
      neutralReaction: false,
    };
  }

  if (answerType === 'partial') {
    if (topicFollowUpCount < 2) {
      return {
        action: 'follow_up',
        nextTopicFollowUpCount: topicFollowUpCount + 1,
        needsRedirect: false,
        noScore: false,
        neutralReaction: false,
      };
    }
    return {
      action: 'next_question',
      nextTopicFollowUpCount: 0,
      needsRedirect: false,
      noScore: false,
      neutralReaction: false,
    };
  }

  return {
    action: 'next_question',
    nextTopicFollowUpCount: 0,
    needsRedirect: false,
    noScore: false,
    neutralReaction: false,
  };
}

const NEXT_STAGE_QUESTIONS = {
  Technical: [
    'Compare SQL versus NoSQL databases for a high-read workload—when would you pick each and why?',
    'How does a hash map handle collisions internally, and what trade-offs exist between chaining and open addressing?',
    'Explain the difference between a process and a thread, and when you would use multi-threading over multi-processing.',
    'How would you diagnose a production API whose latency spiked while CPU stayed normal?',
    'Compare optimistic locking and pessimistic locking when handling concurrent updates.',
  ],
  'DSA / Coding': [
    'How would you detect a cycle in a linked list, and what are the space-time trade-offs?',
    'Compare using a min-heap versus sorting to find the k largest elements in an unsorted array.',
    'How would you design an LRU cache with O(1) get and put operations?',
    'Explain how you would serialize and deserialize a binary tree and which traversal you prefer.',
  ],
  'System Design': [
    'Compare push versus pull fan-out architectures when designing a news feed at scale.',
    'How would you design a distributed rate limiter, and what trade-offs exist between token bucket and sliding window?',
    'If traffic grows 10x on a single primary database, how would you weigh read replicas versus sharding?',
    'How would you design a resilient notification service with delivery guarantees?',
  ],
  Behavioral: [
    'Tell me about a time you had to choose between two technical or project options under a deadline—what trade-offs did you weigh?',
    'Describe a disagreement with a teammate over an implementation decision and how you resolved it.',
    'Tell me about a time a project did not go as planned and what you changed afterward.',
  ],
  HR: [
    'Tell me about a challenging decision you made on a project where you had to balance competing priorities.',
    'What kind of engineering team culture helps you do your best work, and why?',
    'How do you decide what to learn or prioritize when starting something unfamiliar?',
  ],
};

const TRADE_OFF_STAGE_QUESTIONS = [
  'Compare SQL versus NoSQL for storing session and order data—what trade-offs determine your choice?',
  'When scaling reads, how do you weigh adding an in-memory cache like Redis versus adding database read replicas?',
  'Compare synchronous REST calls versus an asynchronous message queue like Kafka—what trade-offs do you accept with each?',
  'Compare an array-backed list versus a linked structure or hash map—when do the memory and lookup trade-offs favor one over the other?',
  'Tell me about a time you had to trade off engineering speed against long-term maintainability—how did you decide?',
];

const Q_STOPWORDS = new Set(['the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'with', 'how', 'would', 'you', 'what', 'when', 'why', 'is', 'are', 'do', 'does', 'can', 'could', 'your', 'that', 'this', 'it', 'if', 'about', 'me', 'tell', 'explain', 'compare', 'versus', 'vs']);

function questionContentTokens(text = '') {
  return new Set(
    String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !Q_STOPWORDS.has(w))
  );
}

export function isQuestionTooSimilar(candidate = '', previousQuestions = [], threshold = 0.72) {
  const candTokens = questionContentTokens(candidate);
  if (candTokens.size < 2) return false;
  for (const prev of previousQuestions) {
    if (!prev) continue;
    const prevTokens = questionContentTokens(prev);
    if (prevTokens.size < 2) continue;
    let inter = 0;
    for (const t of candTokens) {
      if (prevTokens.has(t)) inter++;
    }
    const union = candTokens.size + prevTokens.size - inter;
    if (union > 0 && (inter / union) >= threshold) return true;
  }
  return false;
}

function pickUnaskedQuestion(pool = [], askedQuestions = [], seed = 0) {
  if (!Array.isArray(pool) || pool.length === 0) return '';
  if (!Array.isArray(askedQuestions) || askedQuestions.length === 0) {
    return pool[Math.abs(seed) % pool.length];
  }
  for (let offset = 0; offset < pool.length; offset++) {
    const candidate = pool[(Math.abs(seed) + offset) % pool.length];
    if (!isQuestionTooSimilar(candidate, askedQuestions)) return candidate;
  }
  return pool[Math.abs(seed) % pool.length];
}

export function buildDecisionAlignedFollowUp({
  answerType = 'partial',
  decision,
  userAnswer = '',
  previousQuestion = '',
  stage = 'Technical',
  role = '',
  difficulty = 'medium',
  company = 'Tech Company',
  questionNumber = 2,
  totalQuestions = 8,
  topicFollowUpCount = 0,
  tradeOffsCovered = false,
  focusArea = '',
  nextRealQuestion = null,
  askedQuestions = [],
} = {}) {
  const safeQuestionNumber = Math.max(1, Number(questionNumber) || 2);
  const safeTotalQuestions = Math.max(1, Number(totalQuestions) || 8);
  const resolvedDecision = decision || decideNextTurnAction({
    topicFollowUpCount,
    answerType,
    isLastQuestion: safeQuestionNumber > safeTotalQuestions,
    tradeOffsCovered,
  });

  if (resolvedDecision.action === 'complete') {
    const closingSequence = [
      'That is all the formal questions I have for you today.',
      `Do you have any questions for me about the role, the team, or engineering at ${company}?`,
      "Thank you so much for your time today. We'll be in touch soon with our decision.",
    ];
    return {
      answerType,
      evidenceQuote: '',
      quoteVerified: false,
      microReaction: 'Thank you for walking me through that.',
      followUpQuestion: '',
      closingRemark: closingSequence.join(' '),
      closingSequence,
      nextAction: 'complete',
      topicFollowUpCount: 0,
      needsRedirect: false,
      neutralReaction: false,
      complete: true,
    };
  }

  if (resolvedDecision.action === 'clarification_response') {
    return {
      answerType,
      evidenceQuote: '',
      quoteVerified: false,
      microReaction: 'Good question.',
      followUpQuestion: previousQuestion
        ? `Assume standard production constraints and edge cases. To restate: ${previousQuestion}`
        : 'Assume standard constraints and edge cases—go ahead with your approach.',
      nextAction: 'clarification_response',
      topicFollowUpCount: resolvedDecision.nextTopicFollowUpCount,
      needsRedirect: false,
      neutralReaction: false,
      complete: false,
    };
  }

  if (resolvedDecision.action === 'follow_up') {
    const claim = extractSpecificClaimFromAnswer(userAnswer);
    const tradeOffFocus = isTradeOffFocusArea(focusArea);
    let microReaction = resolvedDecision.neutralReaction
      ? 'Understood, let me narrow that down.'
      : deterministicPick(FALLBACK_MICRO_REACTIONS, safeQuestionNumber);
    let followUpQuestion;

    if (answerType === 'wrong') {
      microReaction = 'Understood, let me nudge you slightly.';
      followUpQuestion = claim
        ? `Take another look at ${claim}—how does its actual complexity or behavior work in the common case?`
        : 'Let us double-check that core assumption—what happens step by step on a small input?';
    } else if (answerType === 'stuck_silence') {
      microReaction = 'No problem, take a breath.';
      followUpQuestion = 'Let us start simple—what is the first basic component or brute-force step you would try?';
    } else if (answerType === 'code_only') {
      microReaction = 'Thanks for writing that out.';
      followUpQuestion = 'Can you walk me through what your code does and why you picked that approach?';
    } else if (answerType === 'repeated') {
      microReaction = 'Got it.';
      followUpQuestion = 'You covered that point already—what alternative or trade-off would you consider instead?';
    } else if (answerType === 'needs_translation') {
      microReaction = 'Got it.';
      followUpQuestion = 'Could you please explain your answer in English so we can continue smoothly?';
    } else if (answerType === 'verbose_shallow') {
      microReaction = 'Let me pause you there.';
      followUpQuestion = tradeOffFocus
        ? 'Can you narrow that down by comparing two specific options and naming the key trade-offs?'
        : 'Can you clarify that with one concrete mechanism or technical example?';
    } else if (claim) {
      microReaction = tradeOffFocus ? 'Got it.' : deterministicPick(FALLBACK_MICRO_REACTIONS, safeQuestionNumber);
      followUpQuestion = tradeOffFocus
        ? `You mentioned ${claim}—what alternative did you consider, and what trade-offs made you choose ${claim}?`
        : `You mentioned ${claim}—how does it handle edge cases or failure scenarios there?`;
    } else if (tradeOffFocus) {
      microReaction = 'Okay, I follow the direction.';
      followUpQuestion = 'Can you compare two concrete options here and explain the trade-offs between them?';
    } else if (focusArea && String(focusArea).trim()) {
      microReaction = 'Got it.';
      followUpQuestion = `Can you clarify that specifically around ${String(focusArea).trim()} with a concrete example?`;
    } else {
      followUpQuestion = getGenericFollowUp(safeQuestionNumber);
    }

    return {
      answerType,
      evidenceQuote: claim,
      quoteVerified: Boolean(claim),
      microReaction,
      followUpQuestion,
      nextAction: 'follow_up',
      topicFollowUpCount: resolvedDecision.nextTopicFollowUpCount,
      needsRedirect: resolvedDecision.needsRedirect,
      neutralReaction: resolvedDecision.neutralReaction,
      complete: false,
    };
  }

  const stagePool = NEXT_STAGE_QUESTIONS[stage] || NEXT_STAGE_QUESTIONS.Technical;
  const tradeOffFocus = isTradeOffFocusArea(focusArea);
  const pool = tradeOffFocus ? TRADE_OFF_STAGE_QUESTIONS : stagePool;
  const pregeneratedPick = !tradeOffFocus
    ? pickPregeneratedAnchorQuestion({
      role,
      stage,
      difficulty,
      askedQuestions,
      seed: safeQuestionNumber - 1,
    })
    : null;
  const nextQ = (nextRealQuestion?.question && !isQuestionTooSimilar(nextRealQuestion.question, askedQuestions))
    ? nextRealQuestion.question
    : (pregeneratedPick?.text || pickUnaskedQuestion(pool, askedQuestions, safeQuestionNumber - 1));

  let microReaction;
  if (answerType === 'off_topic') {
    microReaction = "Let's bring things back to the interview topics and move on.";
  } else if (answerType === 'dont_know' || resolvedDecision.needsRedirect) {
    microReaction = "No problem at all—let's move on to the next question.";
  } else {
    microReaction = "That covers this topic well—let's move on.";
  }

  return {
    answerType,
    evidenceQuote: '',
    quoteVerified: false,
    microReaction,
    followUpQuestion: nextQ,
    nextAction: 'next_question',
    topicFollowUpCount: 0,
    needsRedirect: resolvedDecision.needsRedirect,
    neutralReaction: resolvedDecision.neutralReaction,
    complete: false,
  };
}
