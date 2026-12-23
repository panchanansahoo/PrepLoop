import { randomInt } from 'crypto';
import InterviewScoringService from '../interviewScoringService.ts';

export function extractResponseSignals(response, interviewType = 'dsa') {
  const text = String(response || '');
  const lower = text.toLowerCase();
  const normalizedType = String(interviewType || 'dsa').toLowerCase();
  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  const hasComplexity = /o\s*\(|time complexity|space complexity/.test(lower);
  const hasEdgeCases = /edge case|boundary|empty|null|duplicate|single/.test(lower);
  const hasTradeoffs = /trade.?off|pros?|cons?|cost|latency|memory/.test(lower);
  const hasStructure = /(first|then|next|finally|because|therefore)/.test(lower);
  const hasExample = /for example|e\.g\.|let\s+us\s+say|suppose/.test(lower);

  // HR/behavioral candidates give shorter conversational answers — lower word threshold
  const stuckWordThreshold = (normalizedType === 'hr' || normalizedType === 'behavioral') ? 8 : 14;
  const candidateStuck = wordCount < stuckWordThreshold || /i\s+don't\s+know|stuck|not sure|blanking/.test(lower);

  return {
    wordCount,
    hasComplexity,
    hasEdgeCases,
    hasTradeoffs,
    hasStructure,
    hasExample,
    candidateStuck,
  };
}

export function buildScoreCue(currentScores, interviewType) {
  if (!currentScores || !currentScores.overall) return null;
  const overall = Number(currentScores.overall);
  const normalizedType = String(interviewType || 'dsa').toLowerCase();

  if (overall >= 8) return { level: 'strong', text: 'Strong answer ✓', color: 'green' };
  if (overall >= 6) {
    const cues = {
      dsa: 'Good — add complexity analysis',
      system_design: 'Good — discuss trade-offs',
      behavioral: 'Good — quantify the impact',
      hr: 'Good — add a specific example',
    };
    return { level: 'good', text: cues[normalizedType] || 'Good — add more depth', color: 'yellow' };
  }
  if (overall >= 4) return { level: 'fair', text: 'Try adding more detail', color: 'orange' };
  return { level: 'weak', text: 'Think through your approach first', color: 'red' };
}

export function detectClarificationRequest(candidateResponse) {
  const lower = String(candidateResponse || '').trim().toLowerCase();
  const words = lower.split(/\s+/).filter(Boolean);

  // Only check very short responses (< 12 words) — real answers won't match
  if (words.length > 12) return { isClarification: false };

  const repeatPatterns = /^(what\??|huh\??|sorry\??|come again|repeat|say that again|can you repeat|didn'?t catch|didn'?t hear|pardon)/;
  const clarifyPatterns = /(can you clarify|what do you mean|could you explain|i don'?t understand|what exactly|can you rephrase|not sure i follow)/;

  // Check clarify first — more specific patterns take priority
  if (clarifyPatterns.test(lower)) return { isClarification: true, type: 'clarify' };
  if (repeatPatterns.test(lower)) return { isClarification: true, type: 'repeat' };
  return { isClarification: false };
}

export function buildProgressiveHint(interviewType, stuckCount, _interviewContext = {}) {
  const normalizedType = String(interviewType || 'dsa').toLowerCase();
  const tier = Math.min(3, Math.max(1, stuckCount));

  const hintsByType = {
    dsa: {
      1: "Let's simplify. What would a brute-force approach look like, even if it's not optimal?",
      2: `Consider using a ${['hash map', 'two-pointer technique', 'stack', 'sliding window'][randomInt(4)]}. How might that help here?`,
      3: "Here's the key insight: try breaking the problem into smaller subproblems. Can you implement just the core logic for the base case?",
    },
    system_design: {
      1: "Let's step back. What are the core entities and their relationships?",
      2: "Start with a single-server design first. What components do you need? We can scale it later.",
      3: "The typical architecture here uses a load balancer, app servers, a database, and a cache layer. Can you walk me through how data flows through these?",
    },
    behavioral: {
      1: "Take a moment. Think of a specific project or situation — what was the context?",
      2: "Try the STAR format: Situation, Task, Action, Result. Start with the situation — what was happening?",
      3: "Let me help: think of a time you faced a deadline or conflict. Describe the situation, then tell me what you personally did.",
    },
    hr: {
      1: "No pressure — just share what comes to mind naturally. There are no wrong answers here.",
      2: "Think about what specifically drew you to technology or this field. What was the moment that got you excited?",
      3: "Here's a simple framework: mention what you've done, what you learned, and where you want to go next.",
    },
  };

  const typeHints = hintsByType[normalizedType] || hintsByType.dsa;
  return {
    hintTier: tier,
    hintMessage: typeHints[tier] || typeHints[1],
    isHint: true,
  };
}

export function generateTurnSummary(candidateResponse, interviewType, signals = {}) {
  const text = String(candidateResponse || '').trim();
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 5) return 'Candidate gave a very brief response.';

  const normalizedType = String(interviewType || 'dsa').toLowerCase();
  const lower = text.toLowerCase();
  const parts = [];

  if (normalizedType === 'behavioral' || normalizedType === 'hr') {
    if (/(situation|context|we were facing)/.test(lower)) parts.push('described a situation');
    if (/(i decided|i led|i took|i implemented)/.test(lower)) parts.push('explained personal actions');
    if (/(result|outcome|impact|achieved|reduced|improved)/.test(lower)) parts.push('shared measurable outcome');
    if (parts.length === 0) parts.push('shared a general response without STAR structure');
  } else if (normalizedType === 'system_design' || normalizedType === 'system-design') {
    if (signals.hasTradeoffs) parts.push('discussed trade-offs');
    if (/scale|shard|replica|cache/.test(lower)) parts.push('addressed scalability');
    if (/microservice|api gateway|database/.test(lower)) parts.push('proposed architecture components');
    if (parts.length === 0) parts.push('described a high-level design approach');
  } else {
    if (signals.hasComplexity) parts.push('analyzed complexity');
    if (signals.hasEdgeCases) parts.push('covered edge cases');
    if (signals.hasTradeoffs) parts.push('compared approaches');
    if (parts.length === 0) parts.push('described an approach');
  }

  const preview = words.slice(0, 12).join(' ');
  return `Candidate ${parts.join(', ')}. ("${preview}...")`;
}

export function extractPrimaryTopic(interviewerMessage, _interviewType) {
  const lower = String(interviewerMessage || '').toLowerCase();
  if (!lower || lower.length < 10) return null;

  const topicPatterns = [
    [/time complexity|space complexity|big.?o|runtime/, 'complexity analysis'],
    [/edge case|boundary|corner case|empty input|null/, 'edge cases'],
    [/trade.?off|alternative|compare|pros and cons/, 'trade-offs'],
    [/scale|shard|partition|replica|throughput/, 'scalability'],
    [/star|situation|task|action|result|outcome/, 'STAR structure'],
    [/why did you|walk me through|explain your|reasoning/, 'reasoning depth'],
    [/failure|incident|mistake|went wrong/, 'failure handling'],
    [/how would you test|test case|validate/, 'testing strategy'],
    [/optimize|improve|faster|better approach/, 'optimization'],
    [/motivation|why this|career|excite/, 'career motivation'],
    [/team|collaborate|conflict|disagree/, 'teamwork/conflict'],
  ];

  for (const [pattern, topic] of topicPatterns) {
    if (pattern.test(lower)) return topic;
  }
  return null;
}

export function analyzeInterviewResponse(response, _problemStatement, interviewType, interviewContext = {}) {
  const signals = extractResponseSignals(response, interviewType);
  const normalizedType = String(interviewType || 'dsa').toLowerCase();
  const responseLower = String(response || '').toLowerCase();
  let score = 50;

  score += Math.min(20, Math.floor(signals.wordCount / 8));
  if (signals.hasStructure) score += 8;
  if (signals.hasExample) score += 4;
  const stuckPenalty = (normalizedType === 'hr' || normalizedType === 'behavioral') ? 8 : 18;
  if (signals.candidateStuck) score -= stuckPenalty;

  const nextFocus = [];
  const strengths = [];
  const feedbackSegments = [];

  if (signals.hasStructure) {
    strengths.push('Clear step-by-step structure');
    feedbackSegments.push('Good structure in your explanation');
  }
  if (signals.hasExample) strengths.push('Used concrete examples');

  const hasScalability = /scale|shard|partition|replica|cache|throughput|availability/.test(responseLower);
  const hasStarSignals = /(situation|task|action|result)/.test(responseLower);
  const hasMotivation = /passion|excited|career goal|interested in|drawn to/.test(responseLower);
  const hasValues = /team|collaborate|learn|grow|mentor|culture/.test(responseLower);

  if (normalizedType === 'behavioral' || normalizedType === 'hr') {
    if (hasStarSignals) score += 10;
    if (hasMotivation) score += 5;
    if (hasValues) score += 5;

    if (!hasStarSignals && normalizedType === 'behavioral') {
      nextFocus.push('STAR structure');
      feedbackSegments.push('structure your answer with Situation, Task, Action, Result');
    }
    if (!/\d+%|\d+ team|\d+ month|reduced|improved|increased/.test(responseLower)) {
      nextFocus.push('quantified impact');
      feedbackSegments.push('add specific numbers or metrics to strengthen your story');
    }
    if (normalizedType === 'hr' && !hasMotivation) {
      nextFocus.push('career motivation');
      feedbackSegments.push('share what specifically excites you about this direction');
    }
  } else if (normalizedType === 'system_design' || normalizedType === 'system-design') {
    if (hasScalability) score += 8;
    if (signals.hasTradeoffs) score += 6;
    if (/microservice|monolith|api gateway|message queue|database/.test(responseLower)) score += 6;

    if (!hasScalability) {
      nextFocus.push('scalability discussion');
      feedbackSegments.push('discuss how your design handles scale');
    }
    if (!signals.hasTradeoffs) {
      nextFocus.push('trade-off discussion');
      feedbackSegments.push('compare design alternatives with concrete trade-offs');
    }
  } else {
    if (signals.hasComplexity) score += 8;
    if (signals.hasEdgeCases) score += 7;
    if (signals.hasTradeoffs) score += 5;

    if (signals.hasComplexity) strengths.push('Included complexity reasoning');
    if (!signals.hasComplexity) {
      nextFocus.push('complexity analysis');
      feedbackSegments.push('add explicit time and space complexity');
    }
    if (!signals.hasEdgeCases) {
      nextFocus.push('edge cases');
      feedbackSegments.push('cover key edge cases before concluding');
    }
    if (!signals.hasTradeoffs) {
      nextFocus.push('trade-off discussion');
      feedbackSegments.push('mention trade-offs of your approach');
    }
  }

  const boundedScore = Math.max(0, Math.min(100, score));

  const communicationMetric = Math.max(45, Math.min(95, 55 + (signals.hasStructure ? 15 : 0) + (signals.hasExample ? 10 : 0) + Math.min(10, Math.floor(signals.wordCount / 25)) + (hasStarSignals ? 8 : 0)));
  const decompositionMetric = Math.max(45, Math.min(95, 52 + (signals.hasStructure ? 18 : 0) + (signals.hasEdgeCases ? 10 : 0) + (hasScalability ? 7 : 0)));
  const efficiencyMetric = Math.max(40, Math.min(95, 50 + (signals.hasComplexity ? 18 : 0) + (signals.hasTradeoffs ? 12 : 0) + (hasScalability ? 10 : 0)));

  const rubric = InterviewScoringService.buildTypeRubric(interviewType);
  const weightedScore = Number((
    communicationMetric * rubric.communication +
    decompositionMetric * rubric.decomposition +
    efficiencyMetric * rubric.technical
  ).toFixed(1));

  return {
    score: Number(((boundedScore + weightedScore) / 2).toFixed(1)),
    candidateStuck: signals.candidateStuck,
    feedback: `${feedbackSegments.join('; ') || 'Solid response. Keep refining precision and confidence.'}.`,
    strengths,
    nextFocus,
    metrics: {
      clarity: communicationMetric,
      problemDecomposition: decompositionMetric,
      communication: communicationMetric,
      efficiency: efficiencyMetric,
    },
    contextTurn: interviewContext.turns || 0,
  };
}

export function generateTrendNarrative(scoreTrend, overallScore, areasForImprovement = []) {
  const { trend, volatility, mean } = scoreTrend || {};
  const topGap = areasForImprovement.length > 0 ? areasForImprovement[0].toLowerCase() : null;

  if (trend === 'improving' && volatility !== 'high') {
    return 'Your performance improved steadily throughout the interview. This shows strong learning agility — keep building on that momentum.';
  }
  if (trend === 'declining') {
    return 'Your answers weakened as the interview progressed. Consider pacing yourself — take a moment to organize thoughts before each question.';
  }
  if (volatility === 'high') {
    return 'Your performance was inconsistent — strong on some questions, weaker on others. Focus on building a reliable baseline before pushing for depth.';
  }
  if (trend === 'stable' && (mean || overallScore) >= 70) {
    return "Consistently strong performance. You're ready for harder challenges.";
  }
  if (trend === 'stable' && (mean || overallScore) < 70) {
    const focusArea = topGap ? ` Focus on ${topGap} to unlock the next tier.` : '';
    return `Your performance was consistent but below target.${focusArea}`;
  }
  return 'Keep practicing — more data from future sessions will reveal your performance trajectory.';
}

export function generateDynamicFollowUps(interviewType, areasForImprovement = [], strengths = []) {
  const normalizedType = String(interviewType || 'dsa').toLowerCase();
  const gaps = areasForImprovement.map(a => String(a).toLowerCase());
  const followUps = [];

  if (normalizedType === 'dsa') {
    if (gaps.some(g => g.includes('complexity') || g.includes('time') || g.includes('space'))) {
      followUps.push({ problem_id: null, title: 'Optimize a brute-force solution under strict O(n log n) constraints', reason: 'Builds complexity reasoning under pressure' });
    }
    if (gaps.some(g => g.includes('edge') || g.includes('boundary'))) {
      followUps.push({ problem_id: null, title: 'Solve a problem with tricky edge cases (empty input, single element, duplicates)', reason: 'Strengthens boundary condition awareness' });
    }
    if (gaps.some(g => g.includes('trade-off') || g.includes('alternative'))) {
      followUps.push({ problem_id: null, title: 'Compare two approaches to a problem and justify your final choice', reason: 'Develops trade-off reasoning skills' });
    }
  } else if (normalizedType === 'system_design' || normalizedType === 'system-design') {
    if (gaps.some(g => g.includes('scalab') || g.includes('shard') || g.includes('replica'))) {
      followUps.push({ problem_id: null, title: 'Redesign the system for 100x traffic with specific scaling strategies', reason: 'Tests scalability thinking at production scale' });
    }
    if (gaps.some(g => g.includes('trade-off') || g.includes('cap') || g.includes('consistency'))) {
      followUps.push({ problem_id: null, title: 'Compare microservices vs monolith for a given scenario with concrete trade-offs', reason: 'Builds architectural trade-off vocabulary' });
    }
    if (gaps.some(g => g.includes('architecture') || g.includes('technolog'))) {
      followUps.push({ problem_id: null, title: 'Design a system component using specific technologies and justify each choice', reason: 'Strengthens technology selection reasoning' });
    }
  } else if (normalizedType === 'behavioral') {
    if (gaps.some(g => g.includes('quantif') || g.includes('number') || g.includes('metric'))) {
      followUps.push({ problem_id: null, title: 'Tell a STAR story where you drove measurable impact (with specific numbers)', reason: 'Builds habit of quantifying outcomes' });
    }
    if (gaps.some(g => g.includes('context') || g.includes('situation'))) {
      followUps.push({ problem_id: null, title: 'Describe a complex situation with multiple stakeholders and competing priorities', reason: 'Practices setting strong context before action' });
    }
    if (strengths.some(s => String(s).toLowerCase().includes('star'))) {
      followUps.push({ problem_id: null, title: 'Cross-functional conflict resolution under a tight deadline', reason: 'Challenges strong STAR candidates with higher complexity' });
    }
  } else if (normalizedType === 'hr') {
    if (gaps.some(g => g.includes('motivation') || g.includes('draws you'))) {
      followUps.push({ problem_id: null, title: 'Articulate what specifically draws you to this company and role', reason: 'Strengthens career motivation narrative' });
    }
    if (gaps.some(g => g.includes('self-aware') || g.includes('challenge') || g.includes('weakness'))) {
      followUps.push({ problem_id: null, title: 'Describe a real professional weakness and your concrete improvement plan', reason: 'Develops authentic self-awareness' });
    }
  }

  if (followUps.length === 0) {
    const defaultFollowUps = {
      behavioral: { problem_id: null, title: 'Leadership under ambiguity scenario', reason: 'Tests decision-making with incomplete information' },
      hr: { problem_id: null, title: 'Culture-fit challenge scenario', reason: 'Explores values alignment under pressure' },
      system_design: { problem_id: null, title: 'Higher-scale design variant', reason: 'Tests resilience at 100x traffic' },
      'system-design': { problem_id: null, title: 'Higher-scale design variant', reason: 'Tests resilience at 100x traffic' },
      dsa: { problem_id: null, title: 'Algorithm variant with tighter constraints', reason: 'Tests optimization under stricter time/space bounds' },
    };
    followUps.push(defaultFollowUps[normalizedType] || defaultFollowUps.dsa);
  }

  return followUps.slice(0, 3);
}

export function generateDynamicRecommendations(interviewType, areasForImprovement = [], _strengths = []) {
  const normalizedType = String(interviewType || 'dsa').toLowerCase();

  if (areasForImprovement.length > 0) {
    const topGaps = areasForImprovement.slice(0, 2);
    const actionableAdvice = {
      dsa: `Next session: ${topGaps.join(' and ')}. Try solving 2-3 medium-level problems with explicit complexity proofs before coding.`,
      system_design: `Next session: ${topGaps.join(' and ')}. Practice drawing architecture diagrams with capacity estimates before your next mock.`,
      'system-design': `Next session: ${topGaps.join(' and ')}. Practice drawing architecture diagrams with capacity estimates before your next mock.`,
      behavioral: `Next session: ${topGaps.join(' and ')}. Write down 3 STAR stories with specific metrics before your next practice round.`,
      hr: `Next session: ${topGaps.join(' and ')}. Prepare a concise 90-second career narrative that connects your past to this role.`,
    };
    return actionableAdvice[normalizedType] || `Next session focus: ${topGaps.join(' and ')}.`;
  }

  const typeRecommendations = {
    behavioral: 'Strong communication with well-structured stories. Challenge yourself with cross-functional conflict scenarios next.',
    hr: 'Excellent self-presentation. Practice answering "why this company specifically?" with researched, specific reasons.',
    system_design: 'Solid architecture instincts. Next level: practice capacity estimation and failure mode analysis under time pressure.',
    'system-design': 'Solid architecture instincts. Next level: practice capacity estimation and failure mode analysis under time pressure.',
    dsa: 'Great consistency. Push further by practicing hard-level problems with strict time limits (20 min/problem).',
  };
  return typeRecommendations[normalizedType] || typeRecommendations.dsa;
}

export function generatePerformanceAnalysis(session) {
  const transcript = Array.isArray(session.transcript) ? session.transcript : [];
  const candidateTurns = transcript.filter((entry) => entry.role === 'candidate');
  const candidateTexts = candidateTurns.map((entry) => String(entry.text || ''));
  const totalWords = candidateTexts
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .length;
  const avgWordsPerTurn = candidateTurns.length > 0 ? totalWords / candidateTurns.length : 0;
  const allCandidateText = candidateTexts.join(' ').toLowerCase();
  const interviewType = String(session.interview_type || 'dsa').toLowerCase();

  const dsaSignals = {
    mentionComplexity: /o\s*\(|time complexity|space complexity/.test(allCandidateText),
    mentionEdgeCases: /edge case|boundary|empty|null|duplicate|single/.test(allCandidateText),
    mentionTradeoffs: /trade.?off|pros?|cons?|latency|memory/.test(allCandidateText),
  };

  const behavioralSignals = {
    hasSituation: /situation|context|we were facing|at that time|when we/.test(allCandidateText),
    hasAction: /i decided|i implemented|i led|i created|i organized|i took/.test(allCandidateText),
    hasResult: /result|outcome|impact|achieved|reduced|improved|increased/.test(allCandidateText),
    hasSpecifics: /\d+%|\d+ team|\d+ month|\$\d|reduced by|increased by/.test(allCandidateText),
  };

  const sysDesignSignals = {
    mentionScalability: /scale|horizontal|vertical|shard|partition|replica|load balanc/.test(allCandidateText),
    mentionArchitecture: /microservice|monolith|api gateway|message queue|cache|cdn|database/.test(allCandidateText),
    mentionTradeoffs: /trade.?off|cap theorem|consistency|availability|latency/.test(allCandidateText),
  };

  const hrSignals = {
    hasMotivation: /passion|excited|drawn to|interested in|career goal|aspire|want to/.test(allCandidateText),
    hasValues: /team|collaborate|learn|grow|mentor|culture|value|integrity/.test(allCandidateText),
    hasSelfAwareness: /weakness|improve|learn from|mistake|feedback|challenge/.test(allCandidateText),
  };

  let clarity, decomposition, communication, efficiency;
  const strengths = [];
  const areasForImprovement = [];

  if (interviewType === 'behavioral' || interviewType === 'hr') {
    const bs = interviewType === 'hr' ? hrSignals : behavioralSignals;
    const signalCount = Object.values(bs).filter(Boolean).length;

    clarity = Math.max(45, Math.min(95, 55 + Math.min(25, Math.floor(avgWordsPerTurn / 4))));
    communication = Math.max(45, Math.min(95, 56 + Math.min(20, candidateTurns.length * 3)));
    decomposition = Math.max(45, Math.min(95, 50 + signalCount * 10 + (candidateTurns.length >= 3 ? 8 : 0)));
    efficiency = Math.max(45, Math.min(90, 52 + signalCount * 8));

    if (interviewType === 'behavioral') {
      if (behavioralSignals.hasResult) strengths.push('Completed STAR stories with measurable outcomes');
      if (behavioralSignals.hasSpecifics) strengths.push('Backed claims with specific numbers and data');
      if (behavioralSignals.hasAction) strengths.push('Clearly articulated personal actions and ownership');
      if (!behavioralSignals.hasResult) areasForImprovement.push('Quantify outcomes with numbers, percentages, or business impact');
      if (!behavioralSignals.hasSituation) areasForImprovement.push('Set stronger context before describing actions');
      if (!behavioralSignals.hasSpecifics) areasForImprovement.push('Add specific metrics to make stories more credible');
    } else {
      if (hrSignals.hasMotivation) strengths.push('Clear articulation of career motivation and direction');
      if (hrSignals.hasValues) strengths.push('Strong alignment with team culture and collaboration values');
      if (hrSignals.hasSelfAwareness) strengths.push('Demonstrated self-awareness and growth mindset');
      if (!hrSignals.hasMotivation) areasForImprovement.push('Be more specific about what draws you to this role and company');
      if (!hrSignals.hasSelfAwareness) areasForImprovement.push('Show self-awareness by discussing a real challenge or growth area');
    }
  } else if (interviewType === 'system_design' || interviewType === 'system-design') {
    clarity = Math.max(45, Math.min(95, 55 + Math.min(25, Math.floor(avgWordsPerTurn / 4))));
    decomposition = Math.max(45, Math.min(95, 48 + (sysDesignSignals.mentionArchitecture ? 18 : 4) + (candidateTurns.length >= 3 ? 8 : 0)));
    communication = Math.max(45, Math.min(95, 56 + Math.min(16, candidateTurns.length * 2)));
    efficiency = Math.max(40, Math.min(95, 50 + (sysDesignSignals.mentionScalability ? 18 : 0) + (sysDesignSignals.mentionTradeoffs ? 14 : 0)));

    if (sysDesignSignals.mentionArchitecture) strengths.push('Solid component identification and architecture reasoning');
    if (sysDesignSignals.mentionScalability) strengths.push('Proactive scalability thinking with concrete strategies');
    if (sysDesignSignals.mentionTradeoffs) strengths.push('Thoughtful trade-off analysis between design alternatives');
    if (!sysDesignSignals.mentionScalability) areasForImprovement.push('Address scalability early — discuss sharding, replication, and load balancing');
    if (!sysDesignSignals.mentionArchitecture) areasForImprovement.push('Name specific technologies and justify each choice');
    if (!sysDesignSignals.mentionTradeoffs) areasForImprovement.push('Compare at least two design alternatives with concrete trade-offs');
  } else {
    clarity = Math.max(45, Math.min(95, 55 + Math.min(25, Math.floor(avgWordsPerTurn / 4))));
    decomposition = Math.max(45, Math.min(95, 52 + (dsaSignals.mentionEdgeCases ? 16 : 4) + (candidateTurns.length >= 3 ? 8 : 0)));
    communication = Math.max(45, Math.min(95, 56 + Math.min(16, candidateTurns.length * 2)));
    efficiency = Math.max(40, Math.min(95, 50 + (dsaSignals.mentionComplexity ? 20 : 0) + (dsaSignals.mentionTradeoffs ? 12 : 0)));

    if (avgWordsPerTurn >= 35) strengths.push('Detailed verbal walkthroughs under interview pressure');
    if (dsaSignals.mentionComplexity) strengths.push('Good complexity awareness and algorithmic rigor');
    if (dsaSignals.mentionEdgeCases) strengths.push('Proactive attention to boundary conditions');
    if (dsaSignals.mentionTradeoffs) strengths.push('Balanced trade-off reasoning');
    if (!dsaSignals.mentionComplexity) areasForImprovement.push('State time and space complexity explicitly for each approach');
    if (!dsaSignals.mentionEdgeCases) areasForImprovement.push('Call out edge cases early before implementation details');
    if (!dsaSignals.mentionTradeoffs) areasForImprovement.push('Compare alternatives with concrete trade-offs');
  }

  if (avgWordsPerTurn < 20) areasForImprovement.push('Expand explanations to improve interviewer signal quality');

  const defaultStrengths = {
    behavioral: ['Maintained conversational structure throughout the interview'],
    hr: ['Engaged thoughtfully with cultural and motivational questions'],
    system_design: ['Presented a structured approach to system architecture'],
    'system-design': ['Presented a structured approach to system architecture'],
    dsa: ['Demonstrated systematic problem-solving under timed pressure'],
  };
  const defaultImprovements = {
    behavioral: ['Strengthen stories with quantified outcomes and clearer personal ownership'],
    hr: ['Be more specific about career goals and what draws you to this role'],
    system_design: ['Proactively discuss scalability and failure modes earlier'],
    'system-design': ['Proactively discuss scalability and failure modes earlier'],
    dsa: ['State time and space complexity explicitly for every approach discussed'],
  };

  const followUpProblems = generateDynamicFollowUps(interviewType, areasForImprovement, strengths);
  const recommendations = generateDynamicRecommendations(interviewType, areasForImprovement, strengths);

  return {
    metrics: {
      clarity,
      problemDecomposition: decomposition,
      communication,
      efficiency,
    },
    strengths: strengths.length > 0 ? strengths : (defaultStrengths[interviewType] || defaultStrengths.dsa),
    areasForImprovement: areasForImprovement.length > 0 ? areasForImprovement : (defaultImprovements[interviewType] || defaultImprovements.dsa),
    criticalMistakes: [],
    recommendations,
    followUpProblems,
  };
}
