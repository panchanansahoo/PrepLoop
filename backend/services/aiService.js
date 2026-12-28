import { randomUUID, randomInt } from 'crypto';
import { readFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createLogger } from '../utils/structuredLogger.js';
import NodeCache from 'node-cache';
import { supabaseAdmin } from '../db/supabaseClient.js';
import { isMissingColumnError, isInterviewSchemaCompatibilityError, _knownPayloadIndex, virtualInterviewSessions } from './interviewUtils.js';
import { interviewTelemetryService } from './interviewTelemetryService.js';
import { InterviewStateMachineService } from './interviewStateMachine.js';
import InterviewScoringService from './interviewScoringService.ts';
import { getBenchmarkTier, generatePerQuestionBreakdown, computeTimingAnalysis } from '../utils/interviewBenchmarks.js';
import { InterviewConversationService } from './interviewConversationService.js';
import { InterviewPromptService } from './interviewPromptService.js';
import { InterviewFollowUpRulesService } from './interviewFollowUpRulesService.js';
import interviewGroundingService from './interviewGroundingService.js';
import { canMakeRequest, recordRequest } from '../utils/rateLimitBudget.js';
import { quotaGuard } from './quotaGuard.js';
import {
  DEDUP_WINDOW,
  recordUsedProblem,
  getRecentProblems,
  clearRecentProblems,
  clampScore,
  analyzeAnswerQualityHeuristic,
} from './ai/answerQuality.js';
import { geminiAi, MODEL_CONFIG, INTERVIEW_MODEL_CONFIG } from './ai/geminiConfig.js';
import { CodeReviewService } from './ai/codeReviewAiService.js';
import {
  extractResponseSignals,
  buildScoreCue,
  detectClarificationRequest,
  buildProgressiveHint,
  generateTurnSummary,
  extractPrimaryTopic,
  analyzeInterviewResponse,
  generatePerformanceAnalysis,
  generateTrendNarrative,
  generateDynamicFollowUps,
  generateDynamicRecommendations,
} from './ai/interviewEvaluation.js';

export { DEDUP_WINDOW, recordUsedProblem, getRecentProblems, clearRecentProblems, CodeReviewService };

// Note: Code review implementation is provided in this file; avoid importing
// a non-existent `codeReviewService.js` module which would conflict with the
// local `CodeReviewService` class defined below.

// Use the createLogger function instead of importing logger directly
const logger = createLogger('AIService');

// Initialize cache with 10 minute TTL for interview data
const interviewCache = new NodeCache({ stdTTL: 600, checkperiod: 630 });
let cachedPayloadIndex = _knownPayloadIndex;

// ── Problem Bank (loaded once from JSON) ────────────────────────────────
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
let _problemBank = null;
function loadProblemBank() {
  if (_problemBank) return _problemBank;
  try {
    const raw = readFileSync(join(__dirname, '..', 'data', 'interviewProblemBank.json'), 'utf-8');
    _problemBank = JSON.parse(raw);
  } catch (err) {
    logger.warn('Failed to load interviewProblemBank.json', { error: err?.message });
    _problemBank = null;
  }
  return _problemBank;
}

// Per-user dedup helpers (DEDUP_WINDOW, recordUsedProblem, getRecentProblems, clearRecentProblems)
// are imported from ./ai/answerQuality.js and re-exported above.

// Shared Gemini provider singleton (geminiAi, MODEL_CONFIG, INTERVIEW_MODEL_CONFIG)
// is imported from ./ai/geminiConfig.js.

/**
 * IMPORTANT: Virtual interview sessions are stored in-memory as a fallback mechanism
 * when database schema is incompatible. This Map has the following limitations:
 * 
 * 1. NOT PERSISTENT: Data is lost on server restart
 * 2. NOT THREAD-SAFE: Potential race conditions with concurrent access
 * 3. NOT SCALABLE: Does not work across multiple server instances
 * 
 * For production deployments:
 * - Use Redis or another distributed cache
 * - Implement proper locking mechanisms for concurrent access
 * - Ensure database schema is up-to-date to avoid fallback usage
 */

// ── Constants ────────────────────────────────────────────────────────────
const SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours (keep using imported virtualInterviewSessions)
const SESSION_MAX_SIZE = 500;
const SESSION_CLEANUP_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes

// Periodic eviction of expired virtual sessions to prevent memory leaks
const _sessionCleanupTimer = setInterval(() => {
    const now = Date.now();
    let evicted = 0;
    for (const [key, session] of virtualInterviewSessions) {
        if (now - (session._createdAt || 0) > SESSION_TTL_MS) {
            virtualInterviewSessions.delete(key);
            evicted++;
        }
    }
    // If still over cap after TTL eviction, remove oldest entries
    if (virtualInterviewSessions.size > SESSION_MAX_SIZE) {
        const sorted = [...virtualInterviewSessions.entries()]
            .sort((a, b) => (a[1]._createdAt || 0) - (b[1]._createdAt || 0));
        const toRemove = sorted.slice(0, virtualInterviewSessions.size - SESSION_MAX_SIZE);
        for (const [key] of toRemove) {
            virtualInterviewSessions.delete(key);
            evicted++;
        }
    }
    if (evicted > 0) {
        logger.info(`Virtual session cleanup: evicted ${evicted}, remaining ${virtualInterviewSessions.size}`);
    }
}, SESSION_CLEANUP_INTERVAL_MS);
_sessionCleanupTimer.unref(); // Don't prevent process exit

// `isMissingColumnError` and `isInterviewSchemaCompatibilityError` are imported
// from `interviewUtils.js` at the top of the file. Use the shared helpers to
// avoid duplicate definitions and keep schema-compatibility logic centralized.

// MODEL_CONFIG and INTERVIEW_MODEL_CONFIG are imported from ./ai/geminiConfig.js.

const INTERVIEW_RUNTIME_MODES = ['full_realtime'];

// Pure heuristic helpers (ANSWER_FILLERS, clampScore, analyzeAnswerQualityHeuristic)
// are imported from ./ai/answerQuality.js.

export async function analyzeAnswerQuality(answer = '', question = '', interviewType = '') {
  const heuristic = analyzeAnswerQualityHeuristic(answer, question, interviewType);

  // Heuristic-first gate: if heuristic confidence is high, skip LLM call entirely.
  // This saves ~60% of free-tier API requests.
  const heuristicConfidence = (heuristic.clarityScore + heuristic.specificityScore + heuristic.confidenceScore) / 3;
  if (heuristicConfidence >= 75 || heuristicConfidence <= 20) {
    logger.debug('analyzeAnswerQuality: heuristic confidence sufficient, skipping LLM', {
      heuristicConfidence: heuristicConfidence.toFixed(1),
    });
    return heuristic;
  }

  // Check Gemini budget before making the call
  const geminiBudget = canMakeRequest('gemini');
  const qgCheck = quotaGuard.canUseModel(MODEL_CONFIG.model, 300);
  if (!geminiAi || !geminiBudget.allowed || !qgCheck.allowed) {
    if (!geminiBudget.allowed) {
      logger.info('analyzeAnswerQuality: Gemini budget exhausted, using heuristic', {
        reason: geminiBudget.reason,
      });
    }
    return heuristic;
  }

  try {
    recordRequest('gemini');
    const response = await geminiAi.models.generateContent({
      model: MODEL_CONFIG.model,
      contents: `Question: ${question || 'N/A'}\nAnswer: ${answer || 'N/A'}`,
      config: {
        temperature: 0.2,
        maxOutputTokens: 220,
        responseMimeType: "application/json",
        systemInstruction: "You are an interview evaluator. Return strict JSON only with keys: clarityScore, specificityScore, confidenceScore, needsFollowUp, followUpQuestion, rationale."
      }
    });

    const usageMeta = response?.usageMetadata || {};
    quotaGuard.recordUsage({ provider: 'gemini', model: MODEL_CONFIG.model, promptTokens: Number(usageMeta.promptTokenCount) || 0, completionTokens: Number(usageMeta.candidatesTokenCount) || 0, totalTokens: Number(usageMeta.totalTokenCount) || 300, countTurn: false });
    const raw = response.text || '{}';
    const parsed = JSON.parse(raw);

    return {
      clarityScore: clampScore(parsed.clarityScore ?? heuristic.clarityScore),
      specificityScore: clampScore(parsed.specificityScore ?? heuristic.specificityScore),
      confidenceScore: clampScore(parsed.confidenceScore ?? heuristic.confidenceScore),
      fillerCount: heuristic.fillerCount,
      needsFollowUp: Boolean(parsed.needsFollowUp ?? heuristic.needsFollowUp),
      followUpQuestion: String(parsed.followUpQuestion || heuristic.followUpQuestion),
      rationale: String(parsed.rationale || heuristic.rationale),
      source: 'gemini',
    };
  } catch (error) {
    // On 429 or any Gemini failure, fall back to heuristic
    logger.warn('analyzeAnswerQuality fell back to heuristic scoring', {
      error: error.message,
      isRateLimit: error.status === 429 || error.message?.includes('429'),
    });
    return heuristic;
  }
}

// CodeReviewService is imported from ./ai/codeReviewAiService.js and re-exported above.

/**
 * Feature 2: AI Interview Simulator Service
 * Conducts realistic technical interviews with follow-ups and scoring
 */
export class InterviewSimulatorService {
  static _normalizeInterviewMode(mode) {
    const normalized = String(mode || '').trim().toLowerCase();
    if (INTERVIEW_RUNTIME_MODES.includes(normalized)) {
      return normalized;
    }

    const envMode = String(process.env.AI_INTERVIEW_MODE || '').trim().toLowerCase();
    if (INTERVIEW_RUNTIME_MODES.includes(envMode)) {
      return envMode;
    }

    return 'full_realtime';
  }

  static _buildInterviewRuntime(mode) {
    if (mode === 'full_realtime') {
      return {
        mode,
        realtime: true,
        strategy: 'realtime_voice_bridge',
        transport: 'websocket',
        bargeInEnabled: true,
        fallbackToBatch: false,
        targetFirstAudioMs: 800,
      };
    }

    return {
      mode: 'full_realtime',
      realtime: true,
      strategy: 'realtime_voice_bridge',
      transport: 'websocket',
      bargeInEnabled: true,
      fallbackToBatch: false,
      targetFirstAudioMs: 800,
    };
  }

  static _compressForRealtimeVoice(message, mode) {
    if (mode !== 'full_realtime') {
      return message;
    }

    const normalizedMessage = String(message || '').replace(/\s+/g, ' ').trim();
    if (!normalizedMessage) {
      return 'Good progress. Briefly explain your complexity and one edge case.';
    }

    const tokens = normalizedMessage.split(' ');
    const wordLimit = 35; // Match the prompt's word limit for realtime mode
    if (tokens.length <= wordLimit) {
      return normalizedMessage;
    }

    // Truncate at the last sentence boundary within the word budget
    const truncated = tokens.slice(0, wordLimit).join(' ');
    const lastSentenceEnd = Math.max(
      truncated.lastIndexOf('. '),
      truncated.lastIndexOf('? '),
      truncated.lastIndexOf('! '),
    );

    if (lastSentenceEnd > truncated.length * 0.4) {
      // Found a good sentence boundary past the 40% mark — use it
      return truncated.slice(0, lastSentenceEnd + 1).trim();
    }

    // No good boundary — truncate at word limit with ellipsis
    return `${truncated}...`;
  }

  static _buildStagePlan(interviewType = 'dsa') {
    return InterviewStateMachineService.buildStagePlan(interviewType);
  }

  static _buildInitialInterviewState(interviewType = 'dsa', difficulty = 'medium', companyFocus = null, totalQuestions = null) {
    return InterviewStateMachineService.createInitialState(interviewType, difficulty, companyFocus, totalQuestions);
  }

  static _advanceInterviewStage(state = {}) {
    return InterviewStateMachineService.advanceState(state);
  }

  static async getInterviewSession(sessionId, userId) {
    // Try to get from cache first
    const cacheKey = `interview_session_${sessionId}`;
    let virtualSession = interviewCache.get(cacheKey);

    if (virtualSession && (virtualSession.user_id ?? virtualSession.userId) === userId) {
      if (!virtualSession.interview_context && virtualSession.performance_metrics?.interview_context) {
        virtualSession.interview_context = virtualSession.performance_metrics.interview_context;
      }
      return virtualSession;
    }

    // Check in-memory store
    virtualSession = virtualInterviewSessions.get(sessionId);
    if (virtualSession && (virtualSession.user_id ?? virtualSession.userId) === userId) {
      if (!virtualSession.interview_context && virtualSession.performance_metrics?.interview_context) {
        virtualSession.interview_context = virtualSession.performance_metrics.interview_context;
      }
      // Cache the result
      interviewCache.set(cacheKey, virtualSession);
      return virtualSession;
    }

    // Try to get from database
    const { data: persistedSession, error } = await supabaseAdmin
      .from('interview_sessions')
      .select('*')
      .eq('id', sessionId)
      .eq('user_id', userId)
      .single();

    if (!error && persistedSession) {
      if (!persistedSession.interview_context && persistedSession.performance_metrics?.interview_context) {
        persistedSession.interview_context = persistedSession.performance_metrics.interview_context;
      }
      // Cache the result
      interviewCache.set(cacheKey, persistedSession);
      return persistedSession;
    }

    throw new Error('Interview session not found');
  }

  static async initializeInterview(
    userId,
    interviewType = 'dsa',
    difficulty = 'medium',
    companyFocus = null,
    requestId = null,
    interviewMode = null,
    totalQuestions = null,
    options = {}
  ) {
    try {
      const normalizedMode = this._normalizeInterviewMode(interviewMode);
      const runtime = this._buildInterviewRuntime(normalizedMode);
      const initialInterviewState = this._buildInitialInterviewState(interviewType, difficulty, companyFocus, totalQuestions);
      const telemetryAttributes = {
        'interview.user_id': String(userId || ''),
        'interview.type': String(interviewType || 'dsa'),
        'interview.difficulty': String(difficulty || 'medium'),
        'interview.mode': String(normalizedMode || 'full_realtime'),
      };

      logger.info('Interview session initialized', {
        userId,
        interviewType,
        difficulty,
        companyFocus,
        interviewMode: normalizedMode,
        requestId
      });

      // Create interview session record
      let sessionData = null;
      let sessionError = null;

      const initialSessionId = randomUUID();
      const payloadCandidates = [
        {
          user_id: userId,
          session_id: initialSessionId,
          interview_type: interviewType,
          difficulty_level: difficulty,
          company_focus: companyFocus,
          status: 'in_progress',
          transcript: []
        },
        {
          user_id: userId,
          session_id: initialSessionId,
          interview_type: interviewType,
          difficulty_level: difficulty,
          status: 'in_progress',
          transcript: []
        },
        {
          user_id: userId,
          session_id: initialSessionId,
          interview_type: interviewType,
          difficulty: difficulty,
          company_focus: companyFocus,
          status: 'in_progress',
          transcript: []
        },
        {
          user_id: userId,
          session_id: initialSessionId,
          interview_type: interviewType,
          difficulty: difficulty,
          status: 'in_progress',
          transcript: []
        }
      ];

      // Cache the working schema shape index to avoid re-probing on every call.
      // After the first successful insert, subsequent calls skip directly to the
      // known-good payload shape, eliminating 1-3 unnecessary failed inserts.
      const storedPayloadIndex = interviewCache.get('__knownPayloadIndex');
      let knownPayloadIndex = cachedPayloadIndex ?? (typeof storedPayloadIndex === 'number' ? storedPayloadIndex : null);
      const startIndex = knownPayloadIndex !== null ? knownPayloadIndex : 0;

      for (let i = startIndex; i < payloadCandidates.length; i++) {
        ({ data: sessionData, error: sessionError } = await supabaseAdmin
          .from('interview_sessions')
          .insert(payloadCandidates[i])
          .select()
          .single());

        if (!sessionError) {
          if (knownPayloadIndex === null) {
            knownPayloadIndex = i;
            cachedPayloadIndex = i;
            interviewCache.set('__knownPayloadIndex', i);
            logger.info(`Schema shape cached at index ${i}`);
          }
          break;
        }

        const isSchemaShapeError =
          isMissingColumnError(sessionError, 'company_focus') ||
          isMissingColumnError(sessionError, 'difficulty_level') ||
          isMissingColumnError(sessionError, 'difficulty');

        if (!isSchemaShapeError) {
          break;
        }
      }

      if (sessionError) {
        if (!isInterviewSchemaCompatibilityError(sessionError)) {
          throw new Error(`Failed to create interview session: ${sessionError.message}`);
        }

        logger.warn('Interview schema mismatch; using virtual session fallback', {
          userId,
          interviewType,
          requestId,
          error: sessionError.message,
          code: sessionError.code,
        });

        sessionData = {
          id: randomUUID(),
          user_id: userId,
          interview_type: interviewType,
          difficulty,
          company_focus: companyFocus,
          transcript: [],
          questions_asked: 0,
          follow_ups_count: 0,
          candidate_got_stuck: false,
          interview_context: {
            mode: normalizedMode,
            runtime,
          },
          status: 'in_progress',
          started_at: new Date().toISOString(),
          created_at: new Date().toISOString(),
        };
      }

      // Generate initial problem/scenario
      const problem = await interviewTelemetryService.withSpan(
        'interview.session.problem_select',
        { attributes: telemetryAttributes },
        () => this._generateProblemStatement(interviewType, difficulty, companyFocus, userId, options)
      );

      // Update session with problem
      let updatedSession = null;
      let updateError = null;
      ({ data: updatedSession, error: updateError } = await interviewTelemetryService.withSpan(
        'interview.session.problem_persist',
        {
          attributes: {
            ...telemetryAttributes,
            'interview.session_id': String(sessionData.id || ''),
          },
        },
        () => supabaseAdmin
          .from('interview_sessions')
          .update({
            problem_statement: problem.statement,
            initial_requirements: problem.requirements,
            problem_id: problem.problem_id
          })
          .eq('id', sessionData.id)
          .select()
          .single()
      ));

      if (updateError && !isInterviewSchemaCompatibilityError(updateError)) {
        throw new Error(`Failed to update interview session: ${updateError.message}`);
      }

      if (updateError) {
        sessionData.problem_statement = problem.statement;
        sessionData.initial_requirements = problem.requirements;
        sessionData.problem_id = problem.problem_id;
        sessionData.interview_context = {
          ...(sessionData.interview_context || {}),
          mode: normalizedMode,
          runtime,
          interviewState: initialInterviewState,
          stage: initialInterviewState.stage,
          stageLabel: initialInterviewState.stageLabel,
        };
        virtualInterviewSessions.set(sessionData.id, { ...sessionData, _createdAt: Date.now() });
        
        // Cache the virtual session
        const cacheKey = `interview_session_${sessionData.id}`;
        interviewCache.set(cacheKey, sessionData);
        
        updatedSession = sessionData;
      } else {
        // Cache the database session with initial interview context
        updatedSession.interview_context = {
          ...(updatedSession.interview_context || updatedSession.performance_metrics?.interview_context || {}),
          mode: normalizedMode,
          runtime,
          interviewState: initialInterviewState,
          stage: initialInterviewState.stage,
          stageLabel: initialInterviewState.stageLabel,
        };
        const cacheKey = `interview_session_${updatedSession.id}`;
        interviewCache.set(cacheKey, updatedSession);
      }

      logger.info('Interview session created', {
        userId,
        sessionId: sessionData.id,
        requestId
      });

      return {
        sessionId: updatedSession.id,
        problem: {
          statement: problem.statement,
          requirements: problem.requirements
        },
        stage: initialInterviewState.stage,
        stageLabel: initialInterviewState.stageLabel,
        stagePlan: initialInterviewState.stagePlan,
        interviewMode: normalizedMode,
        runtime,
        initialQuestion: this._composeInitialInterviewQuestion(problem, interviewType, difficulty, companyFocus),
        interviewerGreeting: this._generateInterviewerGreeting(interviewType, companyFocus)
      };

    } catch (error) {
      logger.error('Interview initialization failed', {
        userId,
        interviewType,
        error: error.message,
        requestId
      });
      throw error;
    }
  }

  static async processInterviewResponse(sessionId, userId, candidateResponse, requestId = null, interviewMode = null) {
    const startTime = Date.now();
    
    try {
      logger.info('Processing interview response', {
        sessionId,
        userId,
        responseLength: candidateResponse.length,
        requestId
      });

      // ── Clarification detection: don't penalize for asking questions ──
      const clarificationResult = this._detectClarificationRequest(candidateResponse);
      if (clarificationResult.isClarification) {
        const session = await this.getInterviewSession(sessionId, userId);
        const currentContext = session.interview_context || session.performance_metrics?.interview_context || {};
        const lastInterviewerMsg = currentContext.lastInterviewerPrompt || session.problem_statement || '';

        logger.info('Clarification request detected — repeating without score penalty', {
          sessionId, userId, requestId, clarificationType: clarificationResult.type,
        });

        return {
          interviewerMessage: clarificationResult.type === 'repeat'
            ? `Sure — ${lastInterviewerMsg}`
            : `To clarify: ${lastInterviewerMsg}`,
          feedback: 'Asking clarifying questions is a strong interviewer signal. Take your time.',
          clarifications: [],
          hints: [],
          encouragement: 'Good instinct to clarify before answering.',
          continueInterview: true,
          stage: currentContext.stage || currentContext.interviewState?.stage || 'intake',
          stageLabel: currentContext.stageLabel || currentContext.interviewState?.stageLabel || 'In Progress',
          stagePlan: currentContext.interviewState?.stagePlan || null,
          interviewMode: this._normalizeInterviewMode(interviewMode || currentContext.mode),
          runtime: this._buildInterviewRuntime(this._normalizeInterviewMode(interviewMode || currentContext.mode)),
          current_scores: currentContext.currentScores || null,
          adaptive_update: null,
          adaptive_followup: null,
          score_trend: null,
          telemetry: null,
          is_clarification: true,
        };
      }

      // Get current session
      const session = await this.getInterviewSession(sessionId, userId);
      const currentContext = session.interview_context || session.performance_metrics?.interview_context || {};
      const normalizedMode = this._normalizeInterviewMode(interviewMode || currentContext.mode);
      const telemetryAttributes = {
        'interview.session_id': String(sessionId || ''),
        'interview.user_id': String(userId || ''),
        'interview.mode': String(normalizedMode || 'full_realtime'),
        'interview.type': String(session.interview_type || 'dsa'),
      };
      const runtime = this._buildInterviewRuntime(normalizedMode);
      const interviewType = String(session.interview_type || 'dsa').toLowerCase();
      const responseSignals = this._extractResponseSignals(candidateResponse, interviewType);

      // ── Type-aware missing areas: only inject relevant signals ──────
      const newGaps = [];
      if (interviewType === 'behavioral' || interviewType === 'hr') {
        const responseLower = candidateResponse.toLowerCase();
        if (!/(situation|task|action|result)/.test(responseLower) && interviewType === 'behavioral') newGaps.push('STAR structure');
        if (!/\d+%|\d+ team|reduced|improved|increased/.test(responseLower)) newGaps.push('quantified impact');
      } else if (interviewType === 'system_design' || interviewType === 'system-design') {
        if (!responseSignals.hasTradeoffs) newGaps.push('trade-off discussion');
        if (!/scale|shard|partition|replica|cache/.test(candidateResponse.toLowerCase())) newGaps.push('scalability discussion');
      } else {
        if (!responseSignals.hasComplexity) newGaps.push('complexity analysis');
        if (!responseSignals.hasEdgeCases) newGaps.push('edge cases');
        if (!responseSignals.hasTradeoffs) newGaps.push('trade-off discussion');
      }
      const mergedMissingAreas = Array.from(
        new Set([
          ...(Array.isArray(currentContext.missingAreas) ? currentContext.missingAreas : []),
          ...newGaps,
        ])
      ).slice(-5);

      // ── Turn summary for conversation memory ─────────────────────────
      const turnSummary = this._generateTurnSummary(candidateResponse, interviewType, responseSignals);
      const prevSummaries = Array.isArray(currentContext.turnSummaries) ? currentContext.turnSummaries : [];
      const turnSummaries = [...prevSummaries, turnSummary].slice(-8);

      // ── Topic tracking for anti-repetition ──────────────────────────
      const prevTopics = Array.isArray(currentContext.askedTopics) ? currentContext.askedTopics : [];
      // Extract primary topic from the last interviewer message
      const lastInterviewerTopic = this._extractPrimaryTopic(
        currentContext.lastInterviewerPrompt || '',
        interviewType,
      );
      const askedTopics = lastInterviewerTopic
        ? [...prevTopics, lastInterviewerTopic].slice(-8)
        : prevTopics;

      const interviewContext = {
        ...currentContext,
        mode: normalizedMode,
        runtime,
        turns: (currentContext.turns || 0) + 1,
        lastCandidateSummary: candidateResponse.slice(0, 220),
        lastSignals: responseSignals,
        missingAreas: mergedMissingAreas,
        interviewType,
        turnSummaries,
        askedTopics,
        companyFocus: session.company_focus || null,
      };

      const priorInterviewState = currentContext.interviewState
        || this._buildInitialInterviewState(
          session.interview_type,
          session.difficulty_level || session.difficulty || 'medium',
          session.company_focus || null,
        );
      const advancedInterviewState = this._advanceInterviewStage({
        ...priorInterviewState,
        turns: interviewContext.turns,
      });

      interviewContext.interviewState = advancedInterviewState;
      interviewContext.stage = advancedInterviewState.stage;
      interviewContext.stageLabel = advancedInterviewState.stageLabel;

      // Add candidate response to transcript
      const updatedTranscript = [
        ...(session.transcript || []),
        {
          role: 'candidate',
          text: candidateResponse,
          timestamp: new Date().toISOString()
        }
      ];

      // Generate interviewer follow-up
      let followUp;
      let groundingContext = null;
      try {
        groundingContext = await interviewTelemetryService.withSpan(
          'interview.grounding.fetch',
          {
            attributes: {
              ...telemetryAttributes,
              'interview.stage': String(advancedInterviewState.stage || 'intake'),
            },
          },
          async (span) => {
            const grounded = await interviewGroundingService.fetchContext({
              company: session.company_focus || null,
              role: interviewContext.role || 'SDE',
              difficulty: interviewContext.currentDifficulty || session.difficulty_level || session.difficulty || 'medium',
              stage: advancedInterviewState.stage,
              interviewType,
              missingAreas: interviewContext.missingAreas || [],
              resumeContext: interviewContext.resumeContext || {},
              limit: 4,
            });
            if (grounded?.provider) {
              span.setAttribute('interview.grounding.provider', String(grounded.provider));
            }
            span.setAttribute('interview.grounding.count', Number(grounded?.count || 0));
            return grounded;
          }
        );
      } catch (error) {
        logger.warn('Interview grounding retrieval failed; continuing without grounding', {
          sessionId,
          userId,
          requestId,
          error: error.message,
        });
      }

      try {
        followUp = await interviewTelemetryService.withSpan(
          'interview.followup.generate',
          {
            attributes: {
              ...telemetryAttributes,
              'interview.stage': String(advancedInterviewState.stage || 'intake'),
            },
          },
          () => this._generateInterviewerFollowUp(
            session.problem_statement,
            session.transcript || [],
            candidateResponse,
            session.interview_type,
            interviewContext,
            normalizedMode,
            groundingContext
          )
        );
      } catch (error) {
        logger.warn('Falling back to local interviewer follow-up', {
          sessionId,
          userId,
          requestId,
          error: error.message,
        });
        followUp = InterviewConversationService.buildFallbackFollowUp(normalizedMode, session.interview_type);
      }
      followUp.message = this._compressForRealtimeVoice(followUp.message, normalizedMode);

      // Add interviewer response to transcript
      updatedTranscript.push({
        role: 'interviewer',
        text: followUp.message,
        timestamp: new Date().toISOString()
      });

      // Analyze candidate response
      let analysis;
      try {
        analysis = await interviewTelemetryService.withSpan(
          'interview.analysis.score',
          {
            attributes: {
              ...telemetryAttributes,
              'interview.stage': String(advancedInterviewState.stage || 'intake'),
            },
          },
          async (span) => {
            const analyzed = await this._analyzeInterviewResponse(
              candidateResponse,
              session.problem_statement,
              session.interview_type,
              interviewContext
            );
            span.setAttribute('interview.analysis.score', Number(analyzed?.score || 0));
            span.setAttribute('interview.analysis.stuck', Boolean(analyzed?.candidateStuck));
            return analyzed;
          }
        );
      } catch (error) {
        logger.warn('Falling back to local interview analysis', {
          sessionId,
          userId,
          requestId,
          error: error.message,
        });
        const feedbackByType = {
          behavioral: 'Good structure. Keep improving specificity and measurable outcomes.',
          hr: 'Nice start. Add more detail about your motivation and career direction.',
          system_design: 'Good foundation. Keep improving scalability reasoning and trade-off coverage.',
          'system-design': 'Good foundation. Keep improving scalability reasoning and trade-off coverage.',
        };
        analysis = {
          score: 70,
          candidateStuck: false,
          feedback: feedbackByType[String(session.interview_type || '').toLowerCase()] || 'Good structure. Keep improving clarity and edge-case coverage.',
          strengths: ['Structured thinking'],
        };
      }

      // Update session
      const { currentScores, adaptiveUpdate, adaptiveFollowUp, scoreHistory } = await interviewTelemetryService.withSpan(
        'interview.scoring.update',
        {
          attributes: {
            ...telemetryAttributes,
            'interview.stage': String(advancedInterviewState.stage || 'intake'),
          },
        },
        (span) => {
          const scores = this._calculateRollingScores(analysis, updatedTranscript, session.interview_type, session.experience_level);

          // ── Score history + trend analysis (sliding window) ─────────
          // Must be computed before adaptive difficulty since difficulty decisions
          // depend on trend/volatility data to block escalation for erratic candidates.
          const scoreHistory = InterviewScoringService.buildScoreHistory(
            updatedTranscript,
            interviewContext,
            5,
          );
          const scoreTrend = InterviewScoringService.calculateTrendFromHistory(scoreHistory);

          const currentDifficulty =
            interviewContext.currentDifficulty ||
            session.difficulty_level ||
            session.difficulty ||
            'medium';
          const adaptive = this._deriveAdaptiveDifficulty(currentDifficulty, scores.overall, interviewContext.turns || 1, scoreTrend);
          // #7 Adaptive Difficulty: wire result back so next grounding call uses updated difficulty
          if (adaptive?.newDifficulty && adaptive.newDifficulty !== currentDifficulty) {
            interviewContext.currentDifficulty = adaptive.newDifficulty;
          }

          const followUpRules = InterviewFollowUpRulesService.decideBranch({
            analysis,
            interviewContext: {
              ...interviewContext,
              previousScore: Number(interviewContext?.currentScores?.overall || 0) * 10,
            },
            candidateResponse,
            candidateCode: interviewContext?.lastCandidateCode || '',
            scoreHistory,
            scoreTrend,
          });
          span.setAttribute('interview.score.overall', Number(scores?.overall || 0));
          span.setAttribute('interview.score.difficulty', String(adaptive?.newDifficulty || currentDifficulty));
          span.setAttribute('interview.followup.next_action', String(followUpRules?.nextAction || 'followup_clarify'));
          span.setAttribute('interview.score.trend', String(scoreTrend?.trend || 'stable'));
          span.setAttribute('interview.score.volatility', String(scoreTrend?.volatility || 'stable'));
          span.setAttribute('interview.followup.branch_reason', String(followUpRules?.branchReason || ''));
          span.setAttribute('interview.followup.momentum', String(followUpRules?.momentum || 'neutral'));
          span.setAttribute('interview.followup.recovery_detected', Boolean(followUpRules?.recoveryDetected));
          if (followUpRules?.phrasing) {
            span.setAttribute('interview.followup.recovery_phrase', String(followUpRules.phrasing));
          }
          if (typeof followUpRules?.suggestionTier === 'number') {
            span.setAttribute('interview.followup.suggestion_tier', followUpRules.suggestionTier);
          }
          if (followUpRules?.progressiveCoaching?.phase) {
            span.setAttribute('interview.followup.progressive_coaching_phase', followUpRules.progressiveCoaching.phase);
          }
          return { currentScores: scores, adaptiveUpdate: adaptive, adaptiveFollowUp: followUpRules, scoreHistory };
        }
      );
      const telemetry = this._buildInterviewTelemetrySnapshot({
        previousTelemetry: currentContext.telemetry || {},
        turnNumber: interviewContext.turns || 1,
        previousStage: priorInterviewState.stage,
        nextStage: advancedInterviewState.stage,
        responseLatencyMs: Date.now() - startTime,
        groundingUsed: Boolean(groundingContext?.retrievedQuestions?.length),
        analysisScore: analysis.score,
      });

      // #11 Telemetry: emit structured JSON event for every scored turn
      interviewTelemetryService.logEvent('interview.turn.scored', {
        sessionId,
        turnIndex: interviewContext.turns || 1,
        score: currentScores?.overall ?? null,
        difficulty: interviewContext.currentDifficulty,
        adaptiveNewDifficulty: adaptiveUpdate?.newDifficulty || null,
        adaptiveReason: adaptiveUpdate?.reason || null,
        followupAction: adaptiveFollowUp?.nextAction || null,
        latencyMs: Date.now() - startTime,
        groundingHit: Boolean(groundingContext?.retrievedQuestions?.length),
      });

      // ── Stuck count tracking + progressive hints ───────────────────
      const prevStuckCount = Number(currentContext.stuckCount || 0);
      const stuckCount = analysis.candidateStuck ? prevStuckCount + 1 : 0;
      let progressiveHint = null;
      if (analysis.candidateStuck && stuckCount >= 1) {
        progressiveHint = this._buildProgressiveHint(interviewType, stuckCount, interviewContext);
        logger.info('Progressive hint triggered', {
          sessionId, stuckCount, hintTier: progressiveHint.hintTier,
        });
      }

      const persistedInterviewContext = {
        ...interviewContext,
        currentDifficulty: adaptiveUpdate.newDifficulty,
        adaptiveReason: adaptiveUpdate.reason,
        currentScores,
        lastInterviewerPrompt: followUp.message,
        missingAreas: Array.from(new Set([...(interviewContext.missingAreas || []), ...(analysis.nextFocus || [])])).slice(-5),
        adaptiveFollowUp,
        scoreHistory,
        telemetry,
        stuckCount,
      };

      const updatePayload = {
        transcript: updatedTranscript,
        questions_asked: (session.questions_asked || 0) + 1,
        follow_ups_count: (session.follow_ups_count || 0) + (followUp.isFollowUp ? 1 : 0),
        candidate_got_stuck: analysis.candidateStuck || session.candidate_got_stuck,
        performance_metrics: {
          ...(session.performance_metrics || {}),
          interview_context: persistedInterviewContext,
        },
        updated_at: new Date().toISOString()
      };

      let persistedUpdatedSession = null;
      let updateError = null;
      ({ data: persistedUpdatedSession, error: updateError } = await interviewTelemetryService.withSpan(
        'interview.session.persist',
        {
          attributes: {
            ...telemetryAttributes,
            'interview.stage': String(advancedInterviewState.stage || 'intake'),
            'interview.turn': Number(interviewContext.turns || 1),
          },
        },
        () => supabaseAdmin
          .from('interview_sessions')
          .update(updatePayload)
          .eq('id', sessionId)
          .select()
          .single()
      ));

      const cacheKey = `interview_session_${sessionId}`;
      if (updateError) {
        if (!isInterviewSchemaCompatibilityError(updateError)) {
          throw new Error(`Failed to update interview session: ${updateError.message}`);
        }
        const virtualSession = {
          ...session,
          ...updatePayload,
          interview_context: persistedInterviewContext,
          id: sessionId,
          user_id: userId,
        };
        virtualInterviewSessions.set(sessionId, { ...virtualSession, _createdAt: Date.now() });
        interviewCache.set(cacheKey, virtualSession);
      } else {
        const refreshedSession = {
          ...(persistedUpdatedSession || session),
          ...updatePayload,
          interview_context: persistedInterviewContext,
          id: sessionId,
          user_id: userId,
        };
        interviewCache.set(cacheKey, refreshedSession);
      }

      // Log service usage
      await CodeReviewService._logAIServiceUsage(userId, 'interview_simulation', sessionId, {}, Date.now() - startTime, requestId);

      logger.info('Interview response processed', {
        sessionId,
        userId,
        analysisScore: analysis.score,
        processingTimeMs: Date.now() - startTime,
        requestId
      });

      return {
        interviewerMessage: followUp.message,
        feedback: analysis.feedback,
        clarifications: followUp.clarifications,
        hints: followUp.hints,
        encouragement: followUp.encouragement,
        continueInterview: followUp.continueInterview,
        stage: advancedInterviewState.stage,
        stageLabel: advancedInterviewState.stageLabel,
        stagePlan: advancedInterviewState.stagePlan,
        interviewMode: normalizedMode,
        runtime,
        current_scores: currentScores,
        adaptive_update: adaptiveUpdate,
        adaptive_followup: adaptiveFollowUp,
        score_trend: adaptiveFollowUp?.scoreTrend || null,
        adaptive_note: adaptiveUpdate?.reason || null,
        telemetry,
        progressive_hint: progressiveHint || null,
        score_cue: this._buildScoreCue(currentScores, interviewType),
      };

    } catch (error) {
      logger.error('Interview response processing failed', {
        sessionId,
        userId,
        error: error.message,
        requestId
      });
      throw error;
    }
  }

  static async completeInterview(sessionId, userId, requestId = null) {
    try {
      logger.info('Completing interview', { sessionId, userId, requestId });
      const telemetryAttributes = {
        'interview.session_id': String(sessionId || ''),
        'interview.user_id': String(userId || ''),
      };

      // Get final session data
      const session = await interviewTelemetryService.withSpan(
        'interview.session.load_for_completion',
        { attributes: telemetryAttributes },
        () => this.getInterviewSession(sessionId, userId)
      );

      // Generate comprehensive performance analysis
      const analysis = await interviewTelemetryService.withSpan(
        'interview.completion.analysis',
        {
          attributes: {
            ...telemetryAttributes,
            'interview.type': String(session.interview_type || 'dsa'),
          },
        },
        () => this._generatePerformanceAnalysis(session)
      );

      // Calculate overall scores
      const scores = await interviewTelemetryService.withSpan(
        'interview.completion.scores',
        {
          attributes: {
            ...telemetryAttributes,
            'interview.type': String(session.interview_type || 'dsa'),
          },
        },
        (span) => {
          const calculated = this._calculateScores(analysis, session.transcript, session.interview_type);
          span.setAttribute('interview.score.final', Number(calculated?.interviewScore || 0));
          return calculated;
        }
      );

      // Get or create performance trend
      await this._updatePerformanceTrend(userId, session.interview_type, session.company_focus, scores);

      // ── Compute final session score trend from accumulated history ───
      const sessionContext = session.interview_context || session.performance_metrics?.interview_context || {};
      const finalScoreHistory = Array.isArray(sessionContext.scoreHistory) ? sessionContext.scoreHistory : [];
      const finalScoreTrend = InterviewScoringService.calculateTrendFromHistory(finalScoreHistory);

      const startedAt = new Date(session.started_at || session.created_at || Date.now());
      const totalDurationSeconds = Math.max(0, Math.floor((Date.now() - startedAt.getTime()) / 1000));

      // ── Generate human-readable trend narrative ──────────────────────
      const trendNarrative = this._generateTrendNarrative(finalScoreTrend, scores.interviewScore, analysis.areasForImprovement);

      // ── Benchmark tier & enrichment (no LLM calls) ─────────────────
      const benchmarkTier = getBenchmarkTier(scores.interviewScore, session.interview_type);
      const perQuestionBreakdown = generatePerQuestionBreakdown(
        session.transcript || [],
        sessionContext,
      );
      const timingAnalysis = computeTimingAnalysis(session.transcript || []);

      // Update session with final analysis
      const completionPayload = {
        status: 'completed',
        completed_at: new Date().toISOString(),
        total_duration_seconds: totalDurationSeconds,
        performance_metrics: {
          ...(analysis.metrics || {}),
          trend_narrative: trendNarrative,
          score_trend_summary: {
            trend: finalScoreTrend.trend,
            volatility: finalScoreTrend.volatility,
            mean: finalScoreTrend.mean,
            stdDev: finalScoreTrend.stdDev,
            delta: finalScoreTrend.delta,
            turnsTracked: finalScoreHistory.length,
          },
          benchmark_tier: {
            label: benchmarkTier.label,
            emoji: benchmarkTier.emoji,
            description: benchmarkTier.description,
          },
          per_question_breakdown: perQuestionBreakdown.slice(0, 10),
          timing_analysis: {
            avg_response_seconds: timingAnalysis.avgResponseSeconds,
            total_turns: timingAnalysis.totalTurns,
            recommendation: timingAnalysis.avgResponseSeconds < 30
              ? 'You answered quickly. Take a few more seconds to structure your thoughts.'
              : timingAnalysis.avgResponseSeconds > 120
              ? 'Your responses were quite long. Practice being more concise.'
              : 'Good pacing — your response times are in line with top candidates.',
          },
        },
        strengths: analysis.strengths,
        areas_for_improvement: analysis.areasForImprovement,
        critical_mistakes: analysis.criticalMistakes,
        interview_score: scores.interviewScore,
        communication_clarity_score: scores.communicationScore,
        problem_solving_score: scores.problemSolvingScore,
        technical_depth_score: scores.technicalDepthScore,
        recommendations: analysis.recommendations,
        follow_up_practice_problems: analysis.followUpProblems,
      };

      let completedSession = null;
      let updateError = null;
      ({ data: completedSession, error: updateError } = await interviewTelemetryService.withSpan(
        'interview.session.complete_persist',
        {
          attributes: {
            ...telemetryAttributes,
            'interview.type': String(session.interview_type || 'dsa'),
          },
        },
        () => supabaseAdmin
          .from('interview_sessions')
          .update(completionPayload)
          .eq('id', sessionId)
          .select()
          .single()
      ));

      if (updateError) {
        if (!isInterviewSchemaCompatibilityError(updateError)) {
          throw new Error(`Failed to complete interview: ${updateError.message}`);
        }

        completedSession = {
          ...session,
          ...completionPayload,
          id: sessionId,
          user_id: userId,
        };
        virtualInterviewSessions.set(sessionId, { ...completedSession, _createdAt: Date.now() });
      } else {
        virtualInterviewSessions.delete(sessionId);
        
        // Remove from cache since interview is completed
        const cacheKey = `interview_session_${sessionId}`;
        interviewCache.del(cacheKey);

        // Mirror to mock_interviews so user history and stats see it
        try {
          const interviewerQuestions = (session.transcript || [])
            .filter(m => m.role === 'interviewer' || m.role === 'system')
            .map(m => m.text || m.content || '');
          const candidateResponses = (session.transcript || [])
            .filter(m => m.role === 'candidate' || m.role === 'user')
            .map(m => m.text || m.content || '');

          await supabaseAdmin.from('mock_interviews').insert({
            user_id: userId,
            interview_type: session.interview_type || 'technical',
            difficulty: session.difficulty_level || session.difficulty || 'medium',
            company: session.company_focus || 'General',
            role: session.role || 'Software Engineer',
            duration: totalDurationSeconds,
            questions: interviewerQuestions,
            responses: candidateResponses,
            ai_feedback: analysis.recommendations || '',
            overall_score: scores.interviewScore,
            communication_score: scores.communicationScore,
            technical_score: scores.technicalDepthScore,
            problem_solving_score: scores.problemSolvingScore,
            started_at: session.started_at || new Date().toISOString(),
            completed_at: completionPayload.completed_at
          });
        } catch (mirrorErr) {
          logger.warn('Failed to mirror completed interview to mock_interviews', { error: mirrorErr.message });
        }
      }

      // #11 Telemetry: flush buffered events to database at session completion
      try {
        await interviewTelemetryService.flushEvents(sessionId, supabaseAdmin);
      } catch (flushErr) {
        logger.warn('Failed to flush telemetry events', { error: flushErr.message });
      }

      logger.info('Interview completed', {
        sessionId,
        userId,
        interviewScore: scores.interviewScore,
        requestId
      });

      return completedSession;

    } catch (error) {
      logger.error('Interview completion failed', {
        sessionId,
        userId,
        error: error.message,
        requestId
      });
      throw error;
    }
  }

  static _generateInterviewerGreeting(interviewType, companyFocus) {
    const greetings = {
      dsa: `Thanks for joining. I will run this like a real technical screen. Think out loud, ask clarifying questions, and explain trade-offs as you go.`,
      system_design: `Great to meet you. This will be a realistic system design round. I care about scope, constraints, architecture choices, and trade-offs.`,
      behavioral: `Thanks for being here. We will run this like a structured behavioral interview. Use concrete examples and focus on impact.`,
      hr: `Welcome. This will be a conversational HR round. Be yourself, share what motivates you, and feel free to ask me questions too.`,
      mixed: `Welcome. This will be a blended interview with coding, design, and behavioral prompts, similar to an onsite loop.`
    };

    const greeting = greetings[interviewType] || greetings.dsa;
    
    if (companyFocus) {
      return `${greeting} I will also calibrate style to a ${companyFocus} interview bar.`;
    }
    
    return greeting;
  }

  static _composeInitialInterviewQuestion(problem, interviewType, difficulty, companyFocus) {
    const difficultyTone = {
      easy: 'Start by outlining a straightforward approach, then we can refine.',
      medium: 'Start with your baseline approach and then discuss optimizations.',
      hard: 'Start with assumptions and constraints, then propose a robust approach.'
    };

    const focusLine = companyFocus
      ? `Assume interviewer expectations are aligned with ${companyFocus}.`
      : 'Assume this is a standard top-tier technical interview.';

    if (interviewType === 'behavioral') {
      return `${focusLine} Tell me about a high-pressure project where priorities changed midstream. What was the context, what actions did you take, and what was the measurable outcome?`;
    }

    if (interviewType === 'hr') {
      return `${focusLine} Thanks for joining. Tell me about yourself — what excites you about this career direction and what are you looking for in your next role?`;
    }

    if (interviewType === 'system_design') {
      return `${focusLine} Let's design a production-ready solution for this prompt: ${problem.statement} Start by clarifying scale, users, and non-functional requirements before diving into architecture.`;
    }

    return `${focusLine} Here is your problem: ${problem.statement} ${difficultyTone[difficulty] || difficultyTone.medium}`;
  }

  static generateProblemStatement(interviewType, difficulty, companyFocus, userIdOrOptions = null, maybeOptions = {}) {
    return this._generateProblemStatement(interviewType, difficulty, companyFocus, userIdOrOptions, maybeOptions);
  }

  static _generateProblemStatement(interviewType, difficulty, companyFocus, userIdOrOptions = null, maybeOptions = {}) {
    let userId = null;
    let options = {};

    if (typeof userIdOrOptions === 'string') {
      userId = userIdOrOptions;
      options = maybeOptions && typeof maybeOptions === 'object' ? maybeOptions : {};
    } else if (userIdOrOptions && typeof userIdOrOptions === 'object') {
      options = userIdOrOptions;
      userId = options.userId || null;
    } else if (maybeOptions && typeof maybeOptions === 'object') {
      options = maybeOptions;
    }

    const bank = loadProblemBank();
    const normalizedType = String(interviewType || 'dsa').toLowerCase().replace('system-design', 'system_design');
    const normalizedDifficulty = String(difficulty || 'medium').toLowerCase();

    // Resolve pool from bank, with graceful fallback to hardcoded defaults
    let pool = bank?.[normalizedType]?.[normalizedDifficulty]
      || bank?.[normalizedType]?.medium
      || bank?.dsa?.medium
      || null;

    // Fallback: if bank loading failed, use minimal inline defaults
    if (!pool || !Array.isArray(pool) || pool.length === 0) {
      pool = [
        { id: 'fallback-1', statement: 'Design an LRU Cache with get() and put() operations.', requirements: 'Both operations should be O(1). Support custom capacity.', tags: [], companies: [] },
        { id: 'fallback-2', statement: 'Find the length of the longest substring without repeating characters.', requirements: 'Time: O(n), Space: O(min(n, alphabet)).', tags: [], companies: [] },
      ];
    }

    // Dedup: filter out recently-used problems for this user and explicit used/excluded IDs (Horizon 1.1)
    const explicitExcluded = [
      ...(Array.isArray(options?.usedProblemIds) ? options.usedProblemIds : []),
      ...(Array.isArray(options?.excludeProblemIds) ? options.excludeProblemIds : [])
    ];
    const recentIds = userId ? getRecentProblems(userId) : [];
    const allExcluded = new Set([...recentIds, ...explicitExcluded]);

    let candidates = pool.filter(p => !allExcluded.has(p.id));
    if (candidates.length === 0) candidates = pool; // All exhausted, allow repeats

    // Company-weighted selection: prefer problems tagged for the target company
    if (companyFocus) {
      const companyLower = String(companyFocus).toLowerCase();
      const companyMatches = candidates.filter(
        p => Array.isArray(p.companies) && p.companies.some(c => c.toLowerCase() === companyLower)
      );
      // 70% chance to pick a company-tagged problem if available
      if (companyMatches.length > 0 && randomInt(100) < 70) {
        candidates = companyMatches;
      }
    }

    const selected = candidates[randomInt(candidates.length)];
    if (userId && selected.id) recordUsedProblem(userId, selected.id);

    return {
      problem_id: selected.id || null,
      statement: selected.statement,
      requirements: selected.requirements,
    };
  }

  static async _generateInterviewerFollowUp(
    problemStatement,
    transcript,
    candidateResponse,
    interviewType,
    interviewContext = {},
    interviewMode = 'full_realtime',
    ragContext = null
  ) {
    const prompt = await interviewTelemetryService.withSpan(
      'interview.prompt.build',
      {
        attributes: {
          'interview.mode': String(interviewMode || 'full_realtime'),
          'interview.type': String(interviewType || 'dsa'),
          'interview.stage': String(interviewContext?.stage || interviewContext?.interviewState?.stage || 'intake'),
          'interview.transcript_count': Number(Array.isArray(transcript) ? transcript.length : 0),
        },
      },
      () => InterviewPromptService.buildFollowUpPrompt({
        problemStatement,
        transcript,
        candidateResponse,
        interviewType,
        interviewContext,
        interviewMode,
        ragContext,
      })
    );

    const rawFollowUp = await interviewTelemetryService.withSpan(
      'interview.model.call',
      {
        attributes: {
          'interview.mode': String(interviewMode || 'full_realtime'),
          'interview.type': String(interviewType || 'dsa'),
          'interview.stage': String(interviewContext?.stage || interviewContext?.interviewState?.stage || 'intake'),
          'interview.model.name': String(INTERVIEW_MODEL_CONFIG.model),
        },
      },
      async (span) => {
        const raw = await InterviewConversationService.requestFollowUpContent({
          groqClient: geminiAi,
          modelConfig: INTERVIEW_MODEL_CONFIG,
          prompt,
        });
        span.setAttribute('interview.model.latency_ms', Number(raw.modelLatencyMs || 0));
        span.setAttribute('interview.model.fallback_triggered', Boolean(raw.fallbackTriggered));
        return raw;
      }
    );

    return interviewTelemetryService.withSpan(
      'interview.response.parse',
      {
        attributes: {
          'interview.mode': String(interviewMode || 'full_realtime'),
          'interview.type': String(interviewType || 'dsa'),
          'interview.stage': String(interviewContext?.stage || interviewContext?.interviewState?.stage || 'intake'),
        },
      },
      (span) => {
        const normalized = InterviewConversationService.normalizeFollowUp({
          content: rawFollowUp?.content,
          interviewMode,
          interviewType,
          forceFallback: Boolean(rawFollowUp?.fallbackTriggered),
        });
        span.setAttribute('interview.parse.success', Boolean(normalized.parseSuccess));
        span.setAttribute('interview.parse.fallback_triggered', Boolean(normalized.parseFallbackTriggered));
        span.addEvent('interview.followup.branch', {
          parseFallback: Boolean(normalized.parseFallbackTriggered),
        });
        return {
          ...normalized.followUp,
          telemetryMeta: {
            modelName: String(rawFollowUp?.modelName || INTERVIEW_MODEL_CONFIG.model),
            modelLatencyMs: Number(rawFollowUp?.modelLatencyMs || 0),
            modelFallbackTriggered: Boolean(rawFollowUp?.fallbackTriggered),
            parseFallbackTriggered: Boolean(normalized.parseFallbackTriggered),
            parseSuccess: Boolean(normalized.parseSuccess),
          },
        };
      }
    );
  }

  static _extractResponseSignals(response, interviewType = 'dsa') {
    return extractResponseSignals(response, interviewType);
  }

  static _buildTypeRubric(interviewType) {
    return InterviewScoringService.buildTypeRubric(interviewType);
  }

  // ── Live score cue: short qualitative badge for frontend ──────────────
  static _buildScoreCue(currentScores, interviewType) {
    return buildScoreCue(currentScores, interviewType);
  }

  static _calculateRollingScores(analysis, transcript, interviewType = 'dsa', experienceLevel = null) {
    return InterviewScoringService.calculateRollingScores(analysis, transcript, interviewType, experienceLevel);
  }

  static _deriveAdaptiveDifficulty(currentDifficulty, rollingOverallTen, turns, scoreTrend = null) {
    return InterviewScoringService.deriveAdaptiveDifficulty(currentDifficulty, rollingOverallTen, turns, scoreTrend);
  }

  // ── Clarification request detector ────────────────────────────────────
  static _detectClarificationRequest(candidateResponse) {
    return detectClarificationRequest(candidateResponse);
  }

  // ── 3-tier progressive hint system ────────────────────────────────────
  static _buildProgressiveHint(interviewType, stuckCount, interviewContext = {}) {
    return buildProgressiveHint(interviewType, stuckCount, interviewContext);
  }

  // ── Turn summary: distill candidate response into 1-sentence claim ──
  static _generateTurnSummary(candidateResponse, interviewType, signals = {}) {
    return generateTurnSummary(candidateResponse, interviewType, signals);
  }

  // ── Topic extractor: identify primary probing area from interviewer message ──
  static _extractPrimaryTopic(interviewerMessage, interviewType) {
    return extractPrimaryTopic(interviewerMessage, interviewType);
  }

  static _buildInterviewTelemetrySnapshot({
    previousTelemetry = {},
    turnNumber = 1,
    previousStage = null,
    nextStage = null,
    responseLatencyMs = 0,
    groundingUsed = false,
    analysisScore = null,
  } = {}) {
    return interviewTelemetryService.buildInterviewTelemetrySnapshot({
      previousTelemetry,
      turnNumber,
      previousStage,
      nextStage,
      responseLatencyMs,
      groundingUsed,
      analysisScore,
    });
  }

  static _analyzeInterviewResponse(response, problemStatement, interviewType, interviewContext = {}) {
    return analyzeInterviewResponse(response, problemStatement, interviewType, interviewContext);
  }

  static _generatePerformanceAnalysis(session) {
    return generatePerformanceAnalysis(session);
  }

  // ── Trend Narrative: human-readable coaching from raw score data ──────
  static _generateTrendNarrative(scoreTrend, overallScore, areasForImprovement = []) {
    return generateTrendNarrative(scoreTrend, overallScore, areasForImprovement);
  }

  // ── Dynamic Follow-Up Problems: tailored to actual gaps ──────────────
  static _generateDynamicFollowUps(interviewType, areasForImprovement = [], strengths = []) {
    return generateDynamicFollowUps(interviewType, areasForImprovement, strengths);
  }

  // ── Dynamic Recommendations: actionable coaching based on performance ─
  static _generateDynamicRecommendations(interviewType, areasForImprovement = [], strengths = []) {
    return generateDynamicRecommendations(interviewType, areasForImprovement, strengths);
  }

  static _calculateScores(analysis, transcript, interviewType = 'dsa') {
    const rolling = this._calculateRollingScores(analysis, transcript, interviewType);
    const communicationScore = Math.round((rolling.communication || 0) * 10);
    const problemSolvingScore = Math.round((rolling.problem_solving || 0) * 10);
    const technicalDepthScore = Math.round((rolling.technical_depth || 0) * 10);
    const interviewScore = Math.round((rolling.overall || 0) * 10);
    
    return {
      interviewScore,
      communicationScore,
      problemSolvingScore,
      technicalDepthScore,
    };
  }

  static async _updatePerformanceTrend(userId, interviewType, companyFocus, scores) {
    let trendQuery = supabaseAdmin
      .from('interview_performance_trends')
      .select('*')
      .eq('user_id', userId)
      .eq('interview_type', interviewType);

    trendQuery = companyFocus
      ? trendQuery.eq('company_focus', companyFocus)
      : trendQuery.is('company_focus', null);

    const selectResult = await trendQuery.maybeSingle();
    let existing = selectResult.data;
    const selectError = selectResult.error;

    if (selectError && isMissingColumnError(selectError, 'company_focus')) {
      ({ data: existing } = await supabaseAdmin
        .from('interview_performance_trends')
        .select('*')
        .eq('user_id', userId)
        .eq('interview_type', interviewType)
        .single());
    }

    if (existing) {
      // Update existing trend — proper incremental mean
      const prevCount = Number(existing.interview_count || 0);
      const prevAvg = Number(existing.avg_score || 0);
      const newCount = prevCount + 1;
      const newAvg = prevAvg + (scores.interviewScore - prevAvg) / newCount;

      await supabaseAdmin
        .from('interview_performance_trends')
        .update({
          interview_count: newCount,
          avg_score: Math.round(newAvg * 10) / 10,
          last_interview_date: new Date().toISOString()
        })
        .eq('id', existing.id);
    } else {
      // Create new trend
      const { error: insertError } = await supabaseAdmin
        .from('interview_performance_trends')
        .insert({
          user_id: userId,
          interview_type: interviewType,
          company_focus: companyFocus,
          interview_count: 1,
          avg_score: scores.interviewScore,
          last_interview_date: new Date().toISOString()
        });

      if (insertError && isMissingColumnError(insertError, 'company_focus')) {
        await supabaseAdmin
          .from('interview_performance_trends')
          .insert({
            user_id: userId,
            interview_type: interviewType,
            interview_count: 1,
            avg_score: scores.interviewScore,
            last_interview_date: new Date().toISOString()
          });
      }
    }
  }
}

export async function generateMissingTestCases(title, starterCode = '') {
  if (!geminiAi) return null;
  
  const prompt = `You are an expert competitive programming judge.
Generate exactly 3 JSON test cases for the problem: "${title}".
The starter code is:
${starterCode}

Return ONLY a raw JSON array of objects. Each object must have:
- "input": an array of arguments to pass to the function.
- "output": the expected return value.

CRITICAL: "input" MUST be a list of arguments. If the function takes exactly ONE argument which is an array, you MUST wrap it in another array. For example, if the function takes one array [1,2,3], the input should be [[1,2,3]]. If it takes two arguments (array and int), it should be [[1,2], 5].
Ensure the input arguments exactly match the function signature in the starter code.
Return ONLY the JSON array.`;

  const tcBudget = canMakeRequest('gemini');
  const tcQgCheck = quotaGuard.canUseModel(MODEL_CONFIG.model, 800);
  if (!tcBudget.allowed || !tcQgCheck.allowed) return null;

  try {
    recordRequest('gemini');
    const response = await geminiAi.models.generateContent({
      model: MODEL_CONFIG.model,
      contents: prompt,
      config: {
        temperature: 0.2,
        responseMimeType: "application/json",
        abortSignal: AbortSignal.timeout(15000),
      }
    });
    const usageMeta = response?.usageMetadata || {};
    quotaGuard.recordUsage({
      provider: 'gemini',
      model: MODEL_CONFIG.model,
      promptTokens: Number(usageMeta.promptTokenCount) || 0,
      completionTokens: Number(usageMeta.candidatesTokenCount) || 0,
      totalTokens: Number(usageMeta.totalTokenCount) || 800,
      countTurn: false,
    });

    const parsed = JSON.parse(response.text || '[]');
    if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].input !== undefined) {
      return parsed;
    }
    return null;
  } catch (error) {
    logger.error('Failed to generate test cases', { error: error.message, title });
    return null;
  }
}


export default {
  CodeReviewService,
  InterviewSimulatorService,
  analyzeAnswerQuality,
  analyzeAnswerQualityHeuristic,
  recordUsedProblem,
  getRecentProblems,
  clearRecentProblems,
  DEDUP_WINDOW,
};
