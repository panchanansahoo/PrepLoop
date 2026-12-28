import express from 'express';
import _Groq from 'groq-sdk';
import _multer from 'multer';
import _fs from 'fs';
import _path from 'path';
import _os from 'os';
import _crypto from 'crypto';
import { optionalAuth, authenticateToken, requireAdmin } from '../../middleware/auth.ts';
import { _supabaseAdmin } from '../../db/supabaseClient.js';
import { aiCallWithRetry } from '../../utils/aiClient.js';
import { _getRandomQuestionSet, _getFilteredQuestions, _getQuestionCount } from '../../services/companyQuestionService.ts';
import { _buildInitialVoiceTelemetry, buildVoiceTelemetrySnapshot } from '../../utils/voiceTelemetry.js';
import { buildAnswerFeedbackPrompt, normalizeInterviewFeedback } from '../../utils/interviewFeedback.js';
import { _evaluateFresherAnswer } from '../../services/interviewAnswerEvaluator.js';
import { customInterviewLimiter } from '../../middleware/apiRateLimiter.js';
import { groq, createGroqChatCompletion, _safeDeleteUploadFile, _MAX_HISTORY_TURNS, truncateConversationHistory, deterministicScore, deterministicPick, safeJsonParse, _UPLOAD_DIR, _upload, _COMPANY_CATEGORIES, _getCompanyCategory, _PERSONA_PROFILES, _DEFAULT_ADVANCED_OPTIONS, _INTERVIEW_RUNTIME_MODES, normalizeInterviewRuntimeMode, buildInterviewRuntime, _STAGE_ALIASES, resolveInterviewStage, resolveResumeInterviewModeForExperience, normalizeAdvancedOptions, _formatResumeContext, FRESHER_INTERVIEW_TOTAL_QUESTIONS, _HR_CLOSING_MESSAGE, _STATIC_INTERVIEW_QUESTIONS, _STATIC_INTERVIEW_CLOSINGS, _FRESHER_HR_FIXED, _FRESHER_HR_TOPICS, _FRESHER_HR_CLOSINGS, _FRESHER_TECHNICAL_FIXED, _FRESHER_TECHNICAL_TOPICS, getStaticInterviewQuestions, _getStaticInterviewQuestion, getStaticInterviewClosing, _getFresherTechnicalQuestion, _getFresherTechnicalAIPrompt, _getFresherHRQuestion, _getFresherHRAIPrompt, _getFresherHRClosing, _INTERVIEWER_NAMES, _pickFallbackInterviewerName, _getResumeProjectPrompt, _getTopSkillPrompt, _buildHrResponseSnippet, _getFresherScriptedQuestion, _getFresherQuestionTopic, _getFresherFallbackQuestion, _isFinalNoAnswer, getInterviewerPersona, _getCompanyChallengeProfile, getAdaptiveDifficultyPrompt, buildInterviewMemoryPrompt, buildFocusSignal } from './helpers.js';
import {
  getFresherTopic,
  handleFresherHRFollowUp,
  handleFresherTechnicalFollowUp,
  handleScriptedFollowUp,
  handleFresherScriptedFollowUp,
} from './fresherFlow.js';
import {
  FALLBACK_REACTIONS,
  pickStageFallbackQuestion,
  pickCatchFallbackFollowUp,
} from './fallbackQuestions.js';
import { computeNextMood, getMoodProfile, getMicroReaction, MOODS } from '../../services/interviewerMoodEngine.js';
import { getCompanyInterviewStyle } from '../../data/companyInterviewStyles.js';
import { createLogger } from '../../utils/structuredLogger.js';

const logger = createLogger('company-interview-interaction');
import {
  callFastReply,
  callTurnScoring,
  detectDeterministicAnswerType,
  detectTradeOffsCovered,
  decideNextTurnAction,
  buildDecisionAlignedFollowUp,
  isTradeOffFocusArea,
} from '../../services/llmRouter.js';
import quotaGuard from '../../services/quotaGuard.js';
import {
  createEmptyBuckets,
  incrementBucket,
  recordTurnScoreTelemetry,
  recordCalibrationSnapshotTelemetry,
  getPersistedScoreDistribution,
} from '../../services/scoreCalibrationService.js';
import coachingRouter from './coaching.js';
import { handleAdminCustomFollowUp } from './adminCustomFlow.js';
import { correctSttTechnicalTerms, stripFillersForLlm, getGenericFollowUp } from '../../utils/technicalPronunciation.js';

const router = express.Router();

const MAX_ROLLING_SCORES = 500;

export const scoreDistributionStats = {
  totalScores: 0,
  buckets: createEmptyBuckets(),
  sum: 0,
  min: 100,
  max: 0,
  recentScores: [],
};

export function getScoreDistributionSnapshot() {
  const recent = scoreDistributionStats.recentScores;
  const rollingAvg = recent.length > 0
    ? Math.round(recent.reduce((a, b) => a + b, 0) / recent.length)
    : null;
  return {
    totalScores: scoreDistributionStats.totalScores,
    buckets: { ...scoreDistributionStats.buckets },
    avg: scoreDistributionStats.totalScores > 0
      ? Math.round(scoreDistributionStats.sum / scoreDistributionStats.totalScores)
      : null,
    rollingAvg,
    rollingWindowSize: recent.length,
    min: scoreDistributionStats.totalScores > 0 ? scoreDistributionStats.min : null,
    max: scoreDistributionStats.totalScores > 0 ? scoreDistributionStats.max : null,
  };
}

export function resetScoreDistributionStats() {
  scoreDistributionStats.totalScores = 0;
  scoreDistributionStats.buckets = createEmptyBuckets();
  scoreDistributionStats.sum = 0;
  scoreDistributionStats.min = 100;
  scoreDistributionStats.max = 0;
  scoreDistributionStats.recentScores = [];
}

export function recordTurnScore(score) {
  if (typeof score !== 'number' || !Number.isFinite(score)) return;
  scoreDistributionStats.totalScores++;
  scoreDistributionStats.sum += score;
  scoreDistributionStats.min = Math.min(scoreDistributionStats.min, score);
  scoreDistributionStats.max = Math.max(scoreDistributionStats.max, score);
  scoreDistributionStats.recentScores.push(score);
  if (scoreDistributionStats.recentScores.length > MAX_ROLLING_SCORES) {
    scoreDistributionStats.recentScores.shift();
  }

  incrementBucket(scoreDistributionStats.buckets, score);

  const snapshot = getScoreDistributionSnapshot();
  if (scoreDistributionStats.totalScores % 5 === 0) {
    logger.info('Score calibration stats', snapshot);
    recordCalibrationSnapshotTelemetry(snapshot);
  }
}

// Mount extracted coaching/copilot routes (/hint, /rephrase, /nudge, /copilot-suggest, /clarify, /code-review-live)
router.use(coachingRouter);

// Admin endpoint: query persisted score calibration histogram from interview_telemetry_events
router.get('/score-distribution', authenticateToken, requireAdmin, async (req, res) => {
  const { windowDays = 7, evalProvider = null, difficultyTag = null } = req.query || {};
  const persisted = await getPersistedScoreDistribution({
    windowDays,
    evalProvider: evalProvider ? String(evalProvider) : null,
    difficultyTag: difficultyTag ? String(difficultyTag) : null,
  });

  if (persisted) {
    return res.json(persisted);
  }

  return res.json({
    source: 'memory',
    ...getScoreDistributionSnapshot(),
  });
});

// ─── Follow-up with realistic interviewer behavior ───
export const MAX_FOLLOW_UP_HISTORY_ENTRIES = 50;

router.post('/follow-up', customInterviewLimiter, optionalAuth, async (req, res) => {
  const requestStartTime = Date.now();
  const { company, role, stage: rawStage, interviewMode, interviewRuntimeMode, interviewType, difficulty, previousQuestion, userAnswer, conversationHistory: rawConversationHistory, questionNumber = 2, totalQuestions = 8, lastScore, averageScore, cumulativeScores, sessionScores, code, codeLanguage, useRealQuestions = false, questionBankIds, currentQuestionId, advancedOptions, resumeContext, experienceLevel = 'fresher', questionSource, allQuestions: providedQuestions, questionSetCode: rawQuestionSetCode, token, attemptId, interviewerMood: clientMood = MOODS.NEUTRAL, wasRescued = false, rescueCount = 0, topicFollowUpCount: rawTopicFollowUpCount = 0, answerType: explicitAnswerType = null, tradeOffsCovered: explicitTradeOffsCovered = null, isLastQuestion: explicitIsLastQuestion = null, focusArea = '' } = req.body || {};
  const _questionSetCode = token || rawQuestionSetCode;

  // N8: Cap conversationHistory element count and string lengths early to prevent memory exhaustion
  const conversationHistory = Array.isArray(rawConversationHistory)
    ? rawConversationHistory.slice(-MAX_FOLLOW_UP_HISTORY_ENTRIES).map(item => ({
      ...item,
      content: typeof item?.content === 'string'
        ? item.content.slice(0, 4000)
        : String(item?.content || '').slice(0, 4000),
    }))
    : [];
  const stage = resolveInterviewStage(rawStage, interviewMode, interviewType);
  const resolvedRuntimeMode = normalizeInterviewRuntimeMode(interviewRuntimeMode);
  const runtime = buildInterviewRuntime(resolvedRuntimeMode);

  // Fix #8: Declare safeQuestionNumber BEFORE buildCanonicalFollowUpPayload so the
  // closure can reference it without a ReferenceError (const is not hoisted).
  const parsedQuestionNumber = Number(questionNumber);
  const safeQuestionNumber = Number.isFinite(parsedQuestionNumber) && parsedQuestionNumber >= 1
    ? Math.floor(parsedQuestionNumber)
    : 2;
  const parsedTotalQuestions = Number(totalQuestions);
  const safeTotalQuestions = Number.isFinite(parsedTotalQuestions) && parsedTotalQuestions >= 1
    ? Math.min(20, Math.floor(parsedTotalQuestions))
    : 8;

  if (questionSource !== 'admin-custom' && safeQuestionNumber > safeTotalQuestions + 1) {
    return res.status(400).json({ error: 'Invalid interview question sequence' });
  }

  const buildCanonicalFollowUpPayload = (payload = {}) => {
    const turn = Number(payload?.questionMeta?.sequence);
    return {
      ...payload,
      mode: resolvedRuntimeMode,
      status: payload.complete ? 'completed' : 'in_progress',
      turn: Number.isFinite(turn) ? turn : null,
      nextQuestion: payload.nextQuestion || payload.followUpQuestion || null,
      telemetry: payload.telemetry || buildVoiceTelemetrySnapshot({
        previousTelemetry: req.body?.telemetry || {},
        turnNumber: Number.isFinite(turn) ? turn : safeQuestionNumber,
        previousStage: req.body?.previousStage || req.body?.telemetry?.currentStage || stage,
        nextStage: stage,
        responseLatencyMs: Date.now() - requestStartTime,
        mode: resolvedRuntimeMode,
      }),
    };
  };
  const withRuntime = (payload) => ({
    ...buildCanonicalFollowUpPayload(payload),
    interviewRuntimeMode: resolvedRuntimeMode,
    runtime,
  });
  try {
    // ─── Admin Custom Question Set Flow ───
    if (questionSource === 'admin-custom') {
      await handleAdminCustomFollowUp({
        req,
        res,
        questionSetCode: _questionSetCode,
        attemptId,
        userAnswer,
        code,
        stage,
        safeQuestionNumber,
        providedQuestions,
        withRuntime,
      });
      return;
    }
    const normalizedAdvanced = resolveResumeInterviewModeForExperience(
      normalizeAdvancedOptions(advancedOptions),
      experienceLevel,
      resumeContext
    );
    const fresherScriptMode = normalizedAdvanced.resumeInterviewMode === 'fresher-hr-tech';
    const personalizedQuestionSource = resumeContext ? 'resume' : 'ai';
    const isFresherTechnical = fresherScriptMode && stage === 'Technical';
    const isFresherHR = fresherScriptMode && stage === 'HR';
    const staticQuestions = getStaticInterviewQuestions(stage);

    // Fresher-HR Hybrid Mode: Q1 fixed, Q2-Q11 AI-generated, Q12 wrap-up, Q13 closing
    if (isFresherHR) {
      return res.json(await handleFresherHRFollowUp({
        qNum: safeQuestionNumber,
        userAnswer,
        code,
        resumeContext,
        withRuntime,
      }));
    }

    // Fresher-Technical Hybrid Mode: Q1 fixed, Q2-Q11 AI-generated, Q12-Q13 fixed
    if (isFresherTechnical) {
      return res.json(await handleFresherTechnicalFollowUp({
        qNum: safeQuestionNumber,
        userAnswer,
        code,
        resumeContext,
        withRuntime,
      }));
    }

    if (questionSource === 'scripted' && staticQuestions.length > 0) {
      return res.json(handleScriptedFollowUp({
        stage,
        staticQuestions,
        safeQuestionNumber,
        withRuntime,
      }));
    }

    // If using real questions, get the next question from the bank
    let nextRealQuestion = null;
    let realQuestionMeta = null;
    if (useRealQuestions && questionBankIds && questionBankIds.length > 0) {
      const nextIdx = safeQuestionNumber - 1; // questionNumber is 1-indexed, and we want the next one
      if (nextIdx < questionBankIds.length) {
        const { getQuestionById } = await import('../../services/companyQuestionService.ts');
        nextRealQuestion = await getQuestionById(questionBankIds[nextIdx]);
        if (nextRealQuestion) {
          realQuestionMeta = { id: nextRealQuestion.id, tags: nextRealQuestion.tags, difficulty: nextRealQuestion.difficulty, frequencyScore: nextRealQuestion.frequencyScore };
        }
      }
    }

    // Get reference answer for current question if available
    let referenceAnswer = null;
    if (useRealQuestions && currentQuestionId) {
      const { getQuestionById: getQ } = await import('../../services/companyQuestionService.ts');
      const currentQ = await getQ(currentQuestionId);
      if (currentQ?.answer) referenceAnswer = currentQ.answer;
    }

    if (!groq) {
      const selectedFallbackQuestion = pickStageFallbackQuestion(stage, safeQuestionNumber);
      const isLast = explicitIsLastQuestion === true || ((explicitIsLastQuestion === null || explicitIsLastQuestion === undefined) && safeQuestionNumber > safeTotalQuestions);
      const detAnswerTypeNoGroq = detectDeterministicAnswerType(userAnswer, previousQuestion, {
        explicitAnswerType,
        code,
        conversationHistory: rawConversationHistory,
      });
      const detTradeOffsNoGroq = detectTradeOffsCovered(userAnswer, explicitTradeOffsCovered);
      const decisionNoGroq = decideNextTurnAction({
        topicFollowUpCount: Number(rawTopicFollowUpCount) || 0,
        answerType: detAnswerTypeNoGroq,
        isLastQuestion: isLast,
        tradeOffsCovered: detTradeOffsNoGroq,
      });
      const shouldWrapUpNoGroq = decisionNoGroq.action === 'complete';
      const alignedResultNoGroq = shouldWrapUpNoGroq
        ? null
        : buildDecisionAlignedFollowUp({
          answerType: detAnswerTypeNoGroq,
          decision: decisionNoGroq,
          userAnswer,
          previousQuestion,
          stage,
          company,
          questionNumber: safeQuestionNumber,
          totalQuestions: safeTotalQuestions,
          topicFollowUpCount: Number(rawTopicFollowUpCount) || 0,
          tradeOffsCovered: detTradeOffsNoGroq,
          focusArea,
          nextRealQuestion: {
            question: nextRealQuestion?.question || (isTradeOffFocusArea(focusArea) && decisionNoGroq.action === 'next_question' ? '' : selectedFallbackQuestion),
          },
        });

      return res.json(withRuntime({
        feedback: deterministicPick(FALLBACK_REACTIONS, safeQuestionNumber),
        followUpQuestion: alignedResultNoGroq?.followUpQuestion || '',
        closingRemark: shouldWrapUpNoGroq ? `Thank you so much for your time today! You've given some really thoughtful answers. We'll be in touch soon with next steps. Best of luck!` : undefined,
        complete: shouldWrapUpNoGroq,
        answerType: detAnswerTypeNoGroq,
        nextAction: decisionNoGroq.action,
        topicFollowUpCount: decisionNoGroq.nextTopicFollowUpCount,
        needsRedirect: detAnswerTypeNoGroq === 'off_topic',
        neutralReaction: detAnswerTypeNoGroq === 'off_topic' || detAnswerTypeNoGroq === 'dont_know' || detAnswerTypeNoGroq === 'skipped',
        score: deterministicScore(65, 25, safeQuestionNumber + (userAnswer?.length || 0)),
        strengths: [
          deterministicPick(['Clear communication', 'Structured thinking', 'Good examples'], safeQuestionNumber),
          deterministicPick(['Technical depth', 'Problem-solving mindset', 'Practical approach'], safeQuestionNumber + 1)
        ],
        improvements: [
          deterministicPick(['Add more specific metrics', 'Consider edge cases', 'Discuss trade-offs'], safeQuestionNumber),
          deterministicPick(['Mention real-world experience', 'Think about scalability', 'Explore alternatives'], safeQuestionNumber + 1)
        ],
        interviewerReaction: deterministicPick(['encouraging', 'impressed', 'probing', 'neutral'], safeQuestionNumber),
        thinkTime: deterministicScore(30, 30, safeQuestionNumber),
        hint: deterministicPick(['Think about time vs space trade-offs', 'Consider the edge cases first', 'Try working through a small example', 'What would happen at scale?'], safeQuestionNumber),
        questionSource: nextRealQuestion ? 'database' : personalizedQuestionSource,
        questionMeta: realQuestionMeta || null,
      }));
    }

    const effectiveTotalQuestions = fresherScriptMode ? FRESHER_INTERVIEW_TOTAL_QUESTIONS : safeTotalQuestions;
    const isLastQuestion = explicitIsLastQuestion === true || ((explicitIsLastQuestion === null || explicitIsLastQuestion === undefined) && safeQuestionNumber > effectiveTotalQuestions);
    const detAnswerType = detectDeterministicAnswerType(userAnswer, previousQuestion, {
      explicitAnswerType,
      code,
      conversationHistory: rawConversationHistory,
    });
    const detTradeOffsCovered = detectTradeOffsCovered(userAnswer, explicitTradeOffsCovered);
    const turnDecision = decideNextTurnAction({
      topicFollowUpCount: Number(rawTopicFollowUpCount) || 0,
      answerType: detAnswerType,
      isLastQuestion,
      tradeOffsCovered: detTradeOffsCovered,
    });

    // ─── Dead-End Detection & Rescue (Phase 3B) ───
    const answerWords = String(userAnswer || '').trim().split(/\s+/).filter(Boolean);
    const deadEndKeywords = [
      /\b(i don'?t know|no idea|not sure|can'?t remember|have no clue|no clue)\b/i,
      /\b(skip this|pass on this|give up|pass)\b/i,
      /\b(i do not have a response|i have no answer|no response)\b/i,
    ];
    const isExplicitDeadEnd = deadEndKeywords.some((p) => p.test(String(userAnswer || '')));
    const isTooShort = answerWords.length > 0 && answerWords.length < 15 && !code;
    const isStuckAnswer = isExplicitDeadEnd || isTooShort;

    if (turnDecision.action === 'follow_up' && isStuckAnswer && !wasRescued && Number(rescueCount || 0) === 0 && !isLastQuestion && previousQuestion) {
      const scaffoldHint = stage.includes('Coding') || stage.includes('DSA')
        ? "Let me rephrase that — what if I told you the answer involves a hash map or two-pointer approach? How would you structure that?"
        : stage.includes('System Design')
          ? "Let's break this down together — if we start with a simple client and a single database, what would be the first bottleneck you'd address?"
          : "Let me rephrase that — what if you think back to a specific coursework or team project experience? Walk me through what happened there.";

      return res.json(withRuntime({
        rescueMode: true,
        rescued: true,
        rescueCount: 1,
        score: 45,
        feedback: {
          content: "Let's take a step back and break this question down together.",
          score: 45,
          strengths: ["Willingness to explore another angle"],
          improvements: ["Break down complex problems into smaller components when stuck"],
        },
        followUpQuestion: scaffoldHint,
        microReaction: "No problem at all — let's break this down together.",
        interviewerMood: MOODS.CURIOUS,
        moodProfile: getMoodProfile(MOODS.CURIOUS),
        thinkTime: 35,
        hint: "Think about the simplest case first.",
        difficultyLevel: "easy",
        adaptiveNote: "Candidate stuck. Rescue mode activated with scaffolding.",
        complete: false,
        answerType: detAnswerType,
        nextAction: turnDecision.action,
        topicFollowUpCount: turnDecision.nextTopicFollowUpCount,
        needsRedirect: false,
        neutralReaction: true,
      }));
    }

    if (fresherScriptMode) {
      return res.json(await handleFresherScriptedFollowUp({
        userAnswer,
        stage,
        code,
        company,
        resumeContext,
        safeQuestionNumber,
        effectiveTotalQuestions,
        isLastQuestion,
        withRuntime,
      }));
    }

    const focusSignal = buildFocusSignal(previousQuestion, userAnswer);

    // Build code review context if code was submitted
    const codeContext = code ? `

## Code Submitted by Candidate
Language: ${codeLanguage || 'unknown'}
\`\`\`
${code}
\`\`\`
Evaluate this code as part of your response:
- Correctness: does it solve the problem?
- Time complexity (Big-O)
- Space complexity
- Code quality, readability, edge case handling
- Suggest an optimized version if applicable
Include your evaluation in "codeFeedback" in the JSON response.` : '';

    const adaptivePrompt = getAdaptiveDifficultyPrompt(lastScore, averageScore, cumulativeScores, company, stage);
    const memoryPrompt = buildInterviewMemoryPrompt(conversationHistory, previousQuestion, userAnswer);
    const feedbackPrompt = buildAnswerFeedbackPrompt();

    const focusPrompt = `

  ## Candidate Response Focus Signal
  - Signal: ${focusSignal.label}
  - Guidance: ${focusSignal.note}

  If signal is "over-verbose" or "possibly-off-topic":
  - Start with a polite redirect phrase like "Let me pause you there" or "Let's narrow that down".
  - Ask one specific question tied directly to the original prompt.

  If signal is "under-answered" or "empty":
  - Ask one simpler anchor question.
  - Offer one short cue, then stop talking.

  ## Turn Routing Decision & Practice Focus
  - Detected Answer Type: ${detAnswerType}
  - Turn Decision: ${turnDecision.action} (next topicFollowUpCount: ${turnDecision.nextTopicFollowUpCount})
  ${focusArea ? `- Targeted Practice Focus: "${focusArea}". ${isTradeOffFocusArea(focusArea) ? 'When transitioning to a new question or probing deeper, prioritize comparison questions (e.g., comparing two approaches/architectures and explicitly weighing pros, cons, latency, cost, or complexity).' : 'Tailor your question and probing specifically around this skill.'}` : ''}
  - Follow the turn decision strictly:
    * If action is "follow_up" and answerType is "off_topic": redirect firmly back to "${previousQuestion}" without moving topics.
    * If action is "follow_up" and answerType is "partial" or "wrong": probe one specific claim or clarify the vague point in their answer.
    * If action is "clarification_response": answer their clarifying question briefly and hand the same question back to them.
    * If action is "next_question": acknowledge briefly and advance cleanly to the next topic/question.
  `;

    // Build reference answer context if using real questions
    const referenceContext = referenceAnswer ? `

## Reference Answer (for your evaluation only, DO NOT reveal this to the candidate):
"${referenceAnswer.substring(0, 500)}"
Use this as a benchmark to evaluate the candidate's answer. Score higher if they cover the key points from the reference.` : '';

    // Build real question injection if available
    let realQuestionInstruction = '';

    if (fresherScriptMode && !isLastQuestion) {
      const topic = getFresherTopic(safeQuestionNumber);
      realQuestionInstruction = `

## CRITICAL: Fresher Interview Sequence
You are currently on Question ${safeQuestionNumber} of 12.
For this turn, you MUST evaluate the candidate's last answer and provide feedback.
Then, generating your next question, YOU MUST ASK A QUESTION STRICTLY ABOUT THIS TOPIC: "${topic}".
Do NOT ask a generic follow-up. Transition naturally to this new topic. Keep the question clear and suitable for a fresher level.`;
    } else if (nextRealQuestion && !isLastQuestion) {
      realQuestionInstruction = `

## IMPORTANT: Use This Exact Question as Your Follow-Up
You MUST use this question as your follow-up (present it naturally, in your own words, but keep the core question intact):
"${nextRealQuestion.question}"
Do NOT generate a different question. Transitions should be natural.`;
    }

    const messages = [
      {
        role: 'system',
        content: getInterviewerPersona(company, role, stage, difficulty, safeQuestionNumber, effectiveTotalQuestions, normalizedAdvanced, resumeContext, experienceLevel) + adaptivePrompt + memoryPrompt + codeContext + referenceContext + realQuestionInstruction + `

The candidate just answered a question. You must:
1. React naturally to their answer (say something like "Makes sense", "Got it")
2. Give extremely brief, actionable feedback internally (do not speak the "feedback" block aloud)
3. ${isLastQuestion ? 'This is the LAST answer. Provide a short, warm closing compliment.' : 'Ask a follow-up that digs deeper OR moves to a new topic naturally. Keep the spoken "followUpQuestion" to 1-2 sentences MAX.'}
4. Provide score, strengths, improvements
5. Include a subtle hint for the next question
6. Suggest think time in seconds

IMPORTANT: The "followUpQuestion" and "closingRemark" must sound exactly like a real human speaking casually on a Zoom call. No robotic transitions. Keep it under 3 sentences.
NATURAL SPEECH CONSTRAINTS (STRICT):
- Start with a natural reaction like "Makes sense," "Got it," "That's interesting," or "I see where you're going with that."
- Then smoothly transition into the question using conversational phrasing: "So tell me...", "I'm curious...", "Walk me through...", "What's your take on..."
- NEVER use generic robotic fillers like "Good response," "Great question," "Moving to the next question," or "Let us continue."
- Do not mention being AI.
- Keep the tone professional but warm and conversational.
- Ask ONE clear, focused question at a time. No multi-part questions.
- Do NOT repeat the candidate's full answer back to them.
- Avoid meta prompts such as "walk me through your approach step by step" unless the stage is explicitly DSA/Coding or System Design.
- Do not repeat the exact same follow-up wording twice in a row.
- For fresher Technical interviews, vary the angle across project, coursework, internship, fundamentals, and trade-offs instead of asking for the same concrete example repeatedly.
- Prefer concrete, topic-specific follow-ups tied to the current stage (e.g., OOP/DBMS/OS/networking for Technical; STAR context for Behavioral).
` + focusPrompt + feedbackPrompt + `

SCORING CALIBRATION RUBRIC (0-100 scale, USE FULL RANGE, DO NOT CLUSTER AROUND 70):
* 90-100: Exceptional, accurate response demonstrating thorough understanding, edge cases, trade-offs, and clear communication.
* 75-89: Solid, competent response that answers the core problem correctly with minor omissions.
* 55-74: Partial answer, vague explanations, or missing key trade-offs and edge cases.
* 30-54: Weak, incorrect, or heavily confused understanding of fundamental concepts.
* 0-29: Off-topic, blank, or completely non-functional response.

Respond as JSON:
{
  "feedback": "Internal evaluation of their answer (2 sentences)",
  "microReaction": "Spoken natural micro-reaction (1 sentence, e.g. 'Interesting approach.', 'Hmm, let me push back on that.', 'That is exactly right.')",
  "followUpQuestion": "${isLastQuestion ? 'empty string since this is the last question' : 'Your spoken next question (natural, casual, max 2 sentences)'}",
  ${isLastQuestion ? '"closingRemark": "A warm, natural spoken closing thanking them (max 2 sentences)",' : ''}
  "score": 0-100,
  "strengths": ["specific things done well"],
  "improvements": ["specific things to improve"],
  "interviewerReaction": "encouraging|impressed|probing|neutral|challenging",
  "thinkTime": 30-90,
  "hint": "A gentle nudge if stuck (1 sentence)",
  "difficultyLevel": "easy|medium|hard",
  "adaptiveNote": "Brief explanation of difficulty adjustment"${code ? ',\n  "codeFeedback": {"correctness": "pass|fail|partial", "timeComplexity": "O(...)", "spaceComplexity": "O(...)", "quality": 0-10, "issues": ["issue1"], "optimizedApproach": "brief suggestion"}' : ''}
}`
      },
      ...truncateConversationHistory(conversationHistory || []).map(h => ({
        role: (h.role === 'interviewer' || h.role === 'clarification') ? 'assistant' : 'user',
        content: h.content
      })),
      { role: 'assistant', content: previousQuestion },
      { role: 'user', content: code ? `${userAnswer}\n\n[Code submitted in ${codeLanguage || 'unknown'}]:\n${code}` : userAnswer }
    ];

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages,
          response_format: { type: 'json_object' },
          temperature: 0.75,
          max_tokens: 1000,
        }),
      timeoutMs: 30000,
      maxRetries: 2,
      baseDelayMs: 250,
    });

    const llmDurationMs = Date.now() - requestStartTime;
    logger.debug('Interview LLM turn latency', { questionNumber: safeQuestionNumber, llmDurationMs, model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b' });

    const rawContent = completion.choices[0].message.content;
    const result = safeJsonParse(rawContent);
    if (!result) {
      console.error('Follow-up JSON parse failed, raw:', rawContent?.substring(0, 300));
      throw new Error('AI returned malformed JSON');
    }
    const normalizedResult = normalizeInterviewFeedback(result, {
      stage,
      question: previousQuestion,
      answer: userAnswer,
    });
    const parsedScore = Number(result?.score);
    const resolvedScore = Number.isFinite(parsedScore)
      ? Math.max(0, Math.min(100, Math.round(parsedScore)))
      : 75;
    recordTurnScore(resolvedScore);

    const allScores = Array.isArray(cumulativeScores) && cumulativeScores.length > 0
      ? cumulativeScores
      : (Array.isArray(sessionScores) ? sessionScores : []);
    const updatedScores = [...allScores, resolvedScore];
    const moodResult = computeNextMood(clientMood, {
      score: resolvedScore,
      wordCount: answerWords.length,
      cumulativeScores: updatedScores,
    });
    const nextMood = moodResult.nextMood;
    const microReaction = getMicroReaction(nextMood, {
      customRemark: result?.microReaction,
      seed: safeQuestionNumber,
    });

    const companyStyle = getCompanyInterviewStyle(company);
    const wrapUpSequence = isLastQuestion ? [
      "That is all the formal questions I have for you today.",
      `Do you have any questions for me about the role, the team, or engineering at ${company}?`,
      `Thank you so much for your time today. We'll be in touch within a week with our decision and next steps.`,
    ] : null;

    const shouldComplete = turnDecision.action === 'complete';
    res.json(withRuntime({
      ...normalizedResult,
      score: resolvedScore,
      companyStyle,
      // Completion is decided by the server's question budget, never by the
      // model: without this the frontend never learns the interview is over.
      complete: shouldComplete,
      followUpQuestion: shouldComplete ? '' : normalizedResult.followUpQuestion,
      answerType: detAnswerType,
      nextAction: turnDecision.action,
      topicFollowUpCount: turnDecision.nextTopicFollowUpCount,
      needsRedirect: detAnswerType === 'off_topic',
      neutralReaction: detAnswerType === 'off_topic' || detAnswerType === 'dont_know' || detAnswerType === 'skipped',
      closingRemark: shouldComplete
        ? (result.closingRemark || getStaticInterviewClosing(stage))
        : undefined,
      closingSequence: shouldComplete ? wrapUpSequence : undefined,
      multiPartClosing: shouldComplete ? wrapUpSequence : undefined,
      interviewerReaction: result.interviewerReaction || 'neutral',
      interviewerMood: nextMood,
      moodProfile: getMoodProfile(nextMood),
      microReaction,
      thinkTime: result.thinkTime || 45,
      hint: normalizedResult.hint || 'Try breaking the problem into smaller parts',
      difficultyLevel: result.difficultyLevel || 'medium',
      adaptiveNote: result.adaptiveNote || null,
      codeFeedback: result.codeFeedback || null,
      questionSource: fresherScriptMode ? 'ai-scripted' : (nextRealQuestion ? 'database' : personalizedQuestionSource),
      questionMeta: fresherScriptMode ? { id: `fresher-q-${safeQuestionNumber}`, track: 'fresher-hr-tech', sequence: safeQuestionNumber } : (realQuestionMeta || null),
      referenceAnswer: referenceAnswer || null,
    }));
  } catch (error) {
    console.error('Follow-up error:', error.message?.substring(0, 200));
    if (res.headersSent) return;
    // Graceful fallback — contextual follow-up
    const fallbackNextSeed = pickCatchFallbackFollowUp(stage, experienceLevel, safeQuestionNumber);
    const fallbackFeedback = normalizeInterviewFeedback({
      feedback: 'That answer is a good start, but it needs one concrete example and a clearer takeaway.',
      strengths: [],
      improvements: [],
      hint: 'Add one real example and finish with the result or lesson learned.',
    }, {
      stage,
      question: previousQuestion,
      answer: userAnswer,
    });
    const fallbackScore = deterministicScore(72, 15, safeQuestionNumber + (userAnswer?.length || 0));
    const fallbackWordCount = String(userAnswer || '').trim().split(/\s+/).filter(Boolean).length;
    const fallbackMoodResult = computeNextMood(clientMood, { score: fallbackScore, wordCount: fallbackWordCount });
    const fallbackMicroReaction = getMicroReaction(fallbackMoodResult.nextMood, { seed: safeQuestionNumber });
    const fallbackIsLast = explicitIsLastQuestion === true || ((explicitIsLastQuestion === null || explicitIsLastQuestion === undefined) && safeQuestionNumber > safeTotalQuestions);
    const fallbackAnswerType = detectDeterministicAnswerType(userAnswer, previousQuestion, {
      explicitAnswerType,
      code,
      conversationHistory: rawConversationHistory,
    });
    const fallbackTradeOffs = detectTradeOffsCovered(userAnswer, explicitTradeOffsCovered);
    const fallbackDecision = decideNextTurnAction({
      topicFollowUpCount: Number(rawTopicFollowUpCount) || 0,
      answerType: fallbackAnswerType,
      isLastQuestion: fallbackIsLast,
      tradeOffsCovered: fallbackTradeOffs,
    });
    const fallbackIsComplete = fallbackDecision.action === 'complete';
    const fallbackAlignedResult = fallbackIsComplete
      ? null
      : buildDecisionAlignedFollowUp({
        answerType: fallbackAnswerType,
        decision: fallbackDecision,
        userAnswer,
        previousQuestion,
        stage,
        company,
        questionNumber: safeQuestionNumber,
        totalQuestions: safeTotalQuestions,
        topicFollowUpCount: Number(rawTopicFollowUpCount) || 0,
        tradeOffsCovered: fallbackTradeOffs,
        focusArea,
        nextRealQuestion: {
          question: isTradeOffFocusArea(focusArea) && fallbackDecision.action === 'next_question' ? '' : fallbackNextSeed,
        },
      });
    const fallbackCompanyStyle = getCompanyInterviewStyle(company);
    const fallbackClosingSeq = fallbackIsComplete ? [
      "That is all the formal questions I have for you today.",
      `Do you have any questions for me about the role, the team, or engineering at ${company}?`,
      `Thank you so much for your time today. We'll be in touch within a week with next steps.`,
    ] : undefined;

    res.json(withRuntime({
      ...fallbackFeedback,
      companyStyle: fallbackCompanyStyle,
      complete: fallbackIsComplete,
      followUpQuestion: fallbackAlignedResult?.followUpQuestion || '',
      answerType: fallbackAnswerType,
      nextAction: fallbackDecision.action,
      topicFollowUpCount: fallbackDecision.nextTopicFollowUpCount,
      needsRedirect: fallbackAnswerType === 'off_topic',
      neutralReaction: fallbackAnswerType === 'off_topic' || fallbackAnswerType === 'dont_know' || fallbackAnswerType === 'skipped',
      closingRemark: fallbackIsComplete
        ? getStaticInterviewClosing(stage)
        : undefined,
      closingSequence: fallbackClosingSeq,
      multiPartClosing: fallbackClosingSeq,
      score: fallbackScore,
      interviewerReaction: 'encouraging',
      interviewerMood: fallbackMoodResult.nextMood,
      moodProfile: getMoodProfile(fallbackMoodResult.nextMood),
      microReaction: fallbackMicroReaction,
      thinkTime: 45,
    }));
  }
});


// ─── Fast Spoken Reply (Ultra-Low Latency Conversational Turn) ───
router.post('/fast-reply', customInterviewLimiter, optionalAuth, async (req, res) => {
  const startTime = Date.now();
  const clientAbortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientAbortController.abort();
    }
  });

  const {
    company = 'Tech Company',
    role = 'Software Engineer',
    stage: rawStage = 'Technical',
    interviewMode,
    interviewType,
    previousQuestion = '',
    userAnswer = '',
    questionNumber = 2,
    totalQuestions = 8,
    _experienceLevel = 'fresher',
    lastScore,
    averageScore,
    cumulativeScores,
    conversationHistory = [],
    runningSummary = '',
    topicFollowUpCount: rawTopicFollowUpCount = 0,
    answerType: explicitAnswerType = null,
    tradeOffsCovered: explicitTradeOffsCovered = null,
    isLastQuestion: explicitIsLastQuestion = null,
    focusArea = '',
    code = '',
    interviewerMood = '',
    personaPreset = '',
  } = req.body || {};

  const stage = resolveInterviewStage(rawStage, interviewMode, interviewType);
  const adaptivePrompt = getAdaptiveDifficultyPrompt(lastScore, averageScore, cumulativeScores, company, stage);
  const parsedQuestionNumber = Number(questionNumber);
  const safeQuestionNumber = Number.isFinite(parsedQuestionNumber) && parsedQuestionNumber >= 1
    ? Math.floor(parsedQuestionNumber)
    : 2;
  const parsedTotalQuestions = Number(totalQuestions);
  const safeTotalQuestions = Number.isFinite(parsedTotalQuestions) && parsedTotalQuestions >= 1
    ? Math.min(20, Math.floor(parsedTotalQuestions))
    : 8;

  const isLastQuestion = explicitIsLastQuestion === true || ((explicitIsLastQuestion === null || explicitIsLastQuestion === undefined) && safeQuestionNumber > safeTotalQuestions);
  const topicFollowUpCount = Number(rawTopicFollowUpCount) || 0;
  const detAnswerType = detectDeterministicAnswerType(userAnswer, previousQuestion, {
    answerType: explicitAnswerType,
    code,
    conversationHistory,
  });
  const detTradeOffsCovered = detectTradeOffsCovered(userAnswer, explicitTradeOffsCovered);
  const turnDecision = decideNextTurnAction({
    topicFollowUpCount,
    answerType: detAnswerType,
    isLastQuestion,
    tradeOffsCovered: detTradeOffsCovered,
  });

  if (turnDecision.action === 'complete') {
    const closingRemark = "That is all the formal questions I have for you today. Thank you so much for your time!";
    const wrapUpSequence = [
      "That is all the formal questions I have for you today.",
      `Do you have any questions for me about the role, the team, or engineering at ${company}?`,
      "Thank you so much for your time today. We'll be in touch within a week with our decision.",
    ];
    return res.json({
      answerType: detAnswerType,
      nextAction: 'complete',
      topicFollowUpCount: 0,
      microReaction: "Thank you for walking me through that.",
      followUpQuestion: "",
      closingRemark,
      closingSequence: wrapUpSequence,
      complete: true,
      thinkTime: 0,
      latencyMs: Date.now() - startTime,
    });
  }

  try {
    if (clientAbortController.signal.aborted || res.writableEnded) return;

    const isTechnical = !/hr|behavioral|cultural/i.test(stage || '');
    const cleanedUserAnswer = stripFillersForLlm(correctSttTechnicalTerms(userAnswer || '', { isTechnical }));

    const reply = await callFastReply({
      previousQuestion,
      userAnswer: cleanedUserAnswer || userAnswer,
      company,
      role,
      stage,
      questionNumber: safeQuestionNumber,
      totalQuestions: safeTotalQuestions,
      topicFollowUpCount,
      answerType: detAnswerType,
      tradeOffsCovered: detTradeOffsCovered,
      isLastQuestion,
      focusArea,
      code,
      interviewerMood,
      personaPreset,
      adaptivePrompt,
      history: conversationHistory,
      runningSummary,
      signal: clientAbortController.signal,
      userId: req.user?.id || null,
      ip: req.ip || null,
    });

    if (clientAbortController.signal.aborted || res.writableEnded) return;
    return res.json(reply);
  } catch (err) {
    if (clientAbortController.signal.aborted || res.writableEnded) return;
    console.warn('[Fast Reply] Router exception, using fallback:', err.message?.substring(0, 100));

    const fallbackTransitions = detAnswerType === 'off_topic' || detAnswerType === 'dont_know' || detAnswerType === 'skipped'
      ? ['Understood, let us adjust from there.']
      : [
        'Got it, thanks for walking me through that.',
        'Understood, that makes sense.',
        'I see where you are going with that.',
        'Fair enough, that gives me good context.',
      ];
    const microReaction = deterministicPick(fallbackTransitions, safeQuestionNumber);
    const followUpFallbackObj = buildDecisionAlignedFollowUp({
      answerType: detAnswerType,
      decision: turnDecision,
      userAnswer,
      previousQuestion,
      stage,
      company,
      questionNumber: safeQuestionNumber,
      totalQuestions: safeTotalQuestions,
      topicFollowUpCount,
      tradeOffsCovered: detTradeOffsCovered,
      focusArea,
      nextRealQuestion: {
        question: isTradeOffFocusArea(focusArea) && turnDecision.action === 'next_question' ? '' : getGenericFollowUp(safeQuestionNumber),
      },
    });

    return res.json({
      answerType: detAnswerType,
      nextAction: turnDecision.action,
      topicFollowUpCount: turnDecision.nextTopicFollowUpCount,
      needsRedirect: detAnswerType === 'off_topic',
      neutralReaction: detAnswerType === 'off_topic' || detAnswerType === 'dont_know' || detAnswerType === 'skipped',
      evidenceQuote: followUpFallbackObj.evidenceQuote || '',
      quoteVerified: Boolean(followUpFallbackObj.quoteVerified),
      microReaction: followUpFallbackObj.microReaction || microReaction,
      followUpQuestion: followUpFallbackObj.followUpQuestion || '',
      closingRemark: followUpFallbackObj.closingRemark,
      complete: Boolean(followUpFallbackObj.complete),
      thinkTime: 45,
      latencyMs: Date.now() - startTime,
      modelUsed: 'deterministic-fallback',
      provider: 'deterministic-fallback',
    });
  }
});

// ─── Asynchronous Turn Evaluation & Rubric Scoring ───
router.post('/evaluate-turn', customInterviewLimiter, optionalAuth, async (req, res) => {
  const startTime = Date.now();
  const clientAbortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      clientAbortController.abort();
    }
  });

  const {
    company = 'Tech Company',
    role = 'Software Engineer',
    stage: rawStage = 'Technical',
    previousQuestion = '',
    userAnswer = '',
    code = '',
    codeLanguage = '',
    questionNumber = 2,
    questionDifficulty = '',
    interviewerMood: clientMood = MOODS.NEUTRAL,
    sessionId = null,
    turnId = null,
    focusArea = '',
  } = req.body || {};

  const userCapCheck = quotaGuard.checkUserCap({
    userId: req.user?.id || null,
    ip: req.ip || null,
  });
  if (!userCapCheck.allowed) {
    return res.status(429).json({
      error: userCapCheck.reason,
      code: 'DAILY_CAP_REACHED',
      turnsRemaining: 0,
    });
  }

  const stage = resolveInterviewStage(rawStage);
  const safeQuestionNumber = Math.max(1, Number(questionNumber) || 2);

  let difficultyTag = String(questionDifficulty || '').toLowerCase().trim();
  if (!['easy', 'medium', 'hard', 'staff_architectural'].includes(difficultyTag)) {
    if (/staff|principal|lead|architect/i.test(role) || stage === 'System Design') {
      difficultyTag = 'staff_architectural';
    } else if (safeQuestionNumber <= 1 || stage === 'HR') {
      difficultyTag = 'easy';
    } else if (safeQuestionNumber >= 4 || stage === 'DSA / Coding') {
      difficultyTag = 'hard';
    } else {
      difficultyTag = 'medium';
    }
  }

  try {
    if (clientAbortController.signal.aborted || res.writableEnded) {
      logger.debug('Async turn eval aborted before processing', { questionNumber: safeQuestionNumber });
      return;
    }

    const isTechnical = !/hr|behavioral|cultural/i.test(stage || '');
    const cleanedUserAnswer = stripFillersForLlm(correctSttTechnicalTerms(userAnswer || '', { isTechnical }));

    const evalResult = await callTurnScoring({
      previousQuestion,
      userAnswer: cleanedUserAnswer || userAnswer,
      code,
      codeLanguage,
      company,
      role,
      stage,
      questionNumber: safeQuestionNumber,
      difficultyTag,
      sessionId,
      focusArea,
      signal: clientAbortController.signal,
      userId: req.user?.id || null,
      ip: req.ip || null,
    });

    if (clientAbortController.signal.aborted || res.writableEnded) return;

    if (!evalResult?.turnRecorded) {
      quotaGuard.recordUserTurn({
        userId: req.user?.id || null,
        ip: req.ip || null,
      });
    }

    recordTurnScore(evalResult.score);
    if (!evalResult?.isEstimated && typeof evalResult?.score === 'number') {
      recordTurnScoreTelemetry({
        sessionId,
        score: evalResult.score,
        difficultyTag,
        evalProvider: evalResult.evalProvider,
        evalModelUsed: evalResult.evalModelUsed,
        stage,
      });
    }

    const moodResult = computeNextMood(clientMood, {
      score: evalResult.score,
      wordCount: (userAnswer || '').split(/\s+/).filter(Boolean).length,
    });

    return res.json({
      ...evalResult,
      turnId,
      interviewerMood: moodResult.nextMood,
      questionDifficulty: difficultyTag,
      scoreDistribution: getScoreDistributionSnapshot(),
    });
  } catch (err) {
    if (clientAbortController.signal.aborted || res.writableEnded) return;
    console.warn('[Async Turn Eval] Error, returning estimated status:', err.message?.substring(0, 100));
    quotaGuard.recordUserTurn({
      userId: req.user?.id || null,
      ip: req.ip || null,
    });

    // Return null score + isEstimated: true so failed evaluations never pollute numeric report averages
    return res.json({
      score: null,
      displayScore: 'estimated',
      isEstimated: true,
      status: 'estimated',
      turnId,
      dimensions: { correctness: null, depth: null, communication: null, rawWeighted: null },
      evalModelUsed: 'heuristic-estimated',
      evalProvider: 'heuristic-estimated',
      isFallbackModel: true,
      questionDifficulty: difficultyTag,
      feedback: 'Estimated answer recording (AI evaluation temporarily unavailable).',
      strengths: ['Spoken delivery recorded'],
      improvements: ['Detailed rubric evaluation queued'],
      interviewerReaction: 'neutral',
      latencyMs: Date.now() - startTime,
    });
  }
});

export default router;
