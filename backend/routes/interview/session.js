import { deleteSavedInterview } from '../../services/deleteSavedInterview.js';
import express from 'express';
import crypto from 'crypto';
import { supabaseAdmin } from '../../db/supabaseClient.js';
import { authenticateToken } from '../../middleware/auth.ts';
import { aiCallWithRetry } from '../../utils/aiClient.js';
import { InterviewScoringService } from '../../services/interviewScoringService.ts';
import { interviewTelemetryService } from '../../services/interviewTelemetryService.js';
import ProactiveSuggestionService from '../../services/interviewSuggestionService.js';
import { quotaGuard } from '../../services/quotaGuard.js';
import { stripReasoningTokens } from '../../services/openRouterService.js';
import {
  groq,
  INTERVIEW_START_COIN_COST,
  spendCoinsForInterviewStart,
  refundCoinsForInterviewStartFailure,
  generateAIQuestion,
  getFallbackQuestions,
  resolveDynamicDifficulty,
  classifyCandidateAnswer,
} from './helpers.js';

const router = express.Router();

router.post('/start', authenticateToken, async (req, res) => {
  let didCharge = false;
  try {
    const { userHistory, recentSessions, usedProblemIds: rawUsedProblemIds } = req.body || {};
    const type = req.body?.type || req.body?.mode || 'technical';
    let difficulty = req.body?.difficulty || 'medium';

    const validTypes = ['technical', 'behavioral', 'hr', 'system-design', 'coding', 'dsa', 'company', 'fresher', 'mixed'];
    if (!type || !validTypes.includes(type)) {
      return res.status(400).json({
        error: 'Invalid interview type',
        validTypes,
        received: type
      });
    }

    const validDifficulties = ['easy', 'medium', 'hard', 'adaptive', 'calibrated'];
    if (!difficulty || !validDifficulties.includes(difficulty)) {
      return res.status(400).json({
        error: 'Invalid difficulty level',
        validDifficulties,
        received: difficulty
      });
    }

    // Starting difficulty calibration (Horizon 1.2)
    const historyList = Array.isArray(userHistory) ? userHistory : (Array.isArray(recentSessions) ? recentSessions : []);
    if (difficulty === 'calibrated' || historyList.length > 0) {
      if (typeof InterviewScoringService?.deriveStartingDifficulty === 'function') {
        difficulty = InterviewScoringService.deriveStartingDifficulty(
          historyList,
          req.body.preferredDifficulty || (difficulty === 'calibrated' ? 'medium' : difficulty),
          type
        );
      } else if (difficulty === 'calibrated') {
        difficulty = 'medium';
      }
    }

    const usedProblemIds = (Array.isArray(rawUsedProblemIds) ? rawUsedProblemIds : []).map(String).filter(Boolean);

    const spendResult = await spendCoinsForInterviewStart(
      req.user.id,
      INTERVIEW_START_COIN_COST,
      req.requestId ? `interview-start:${req.requestId}` : null
    );

    if (!spendResult.ok) {
      return res.status(402).json({
        error: 'Insufficient coins',
        required: INTERVIEW_START_COIN_COST,
        coins: spendResult.currentCoins,
      });
    }
    didCharge = true;

    const aiQuestion = await generateAIQuestion(type, difficulty, [], { usedProblemIds });

    let selectedQuestion = null;
    let selectedQuestions = [];

    if (aiQuestion) {
      const qText = aiQuestion.question || '';
      const pid = aiQuestion.problem_id || aiQuestion.problemId || aiQuestion.id || `q_${crypto.createHash('md5').update(qText).digest('hex').slice(0, 10)}`;
      aiQuestion.problem_id = pid;
      aiQuestion.problemId = pid;
      selectedQuestion = aiQuestion;
      selectedQuestions = [aiQuestion];
    } else {
      const questions = getFallbackQuestions(type, difficulty);
      const unusedFallback = questions.filter(q => {
        const qId = q.problem_id || q.problemId || `q_${crypto.createHash('md5').update(q.question || '').digest('hex').slice(0, 10)}`;
        q.problem_id = qId;
        q.problemId = qId;
        return !usedProblemIds.includes(qId);
      });
      const pool = unusedFallback.length > 0 ? unusedFallback : questions;

      const questionCount = 5;
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = crypto.randomInt(i + 1);
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      selectedQuestions = shuffled.slice(0, Math.min(questionCount, shuffled.length)).map(q => {
        const pid = q.problem_id || q.problemId || `q_${crypto.createHash('md5').update(q.question || '').digest('hex').slice(0, 10)}`;
        q.problem_id = pid;
        q.problemId = pid;
        return q;
      });
      selectedQuestion = selectedQuestions[0] || null;
    }

    const selectedProblemId = selectedQuestion?.problem_id || selectedQuestion?.problemId || null;
    const updatedUsedProblemIds = selectedProblemId
      ? Array.from(new Set([...usedProblemIds, selectedProblemId]))
      : usedProblemIds;

    res.json({
      questions: selectedQuestions,
      firstQuestion: selectedQuestion,
      question: selectedQuestion,
      problemId: selectedProblemId,
      usedProblemIds: updatedUsedProblemIds,
      difficulty,
    });
  } catch (error) {
    if (didCharge && req.user?.id) {
      try {
        await refundCoinsForInterviewStartFailure(
          req.user.id,
          INTERVIEW_START_COIN_COST,
          req.requestId ? `interview-refund:${req.requestId}` : null
        );
      } catch (refundError) {
        console.error('Interview coin refund error:', refundError);
      }
    }
    console.error('Error starting interview:', error);
    res.status(500).json({
      error: 'Failed to start interview',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.post('/next-question', authenticateToken, async (req, res) => {
  try {
    const { previousResponses, previousScores, previousTopics, usedProblemIds: rawUsedProblemIds } = req.body || {};
    const type = req.body?.type || req.body?.mode;
    const difficulty = req.body?.difficulty || 'medium';

    const validTypes = ['technical', 'behavioral', 'hr', 'system-design', 'coding', 'dsa', 'company', 'fresher', 'mixed'];
    if (!type || !validTypes.includes(type)) {
      return res.status(400).json({
        error: 'Invalid interview type',
        validTypes,
        received: type
      });
    }

    const validDifficulties = ['easy', 'medium', 'hard', 'adaptive', 'calibrated'];
    if (!validDifficulties.includes(difficulty)) {
      return res.status(400).json({
        error: 'Invalid difficulty level',
        validDifficulties,
        received: difficulty
      });
    }

    const usedProblemIds = (Array.isArray(rawUsedProblemIds) ? rawUsedProblemIds : []).map(String).filter(Boolean);

    // AI2: Cap history length and sanitize question content to prevent prompt injection and unbounded prompt growth
    const MAX_PREV_QUESTIONS = 10;
    const MAX_QUESTION_LEN = 300;

    const safeResponses = Array.isArray(previousResponses)
      ? previousResponses.slice(-MAX_PREV_QUESTIONS)
      : [];

    const previousQuestions = safeResponses
      .map(r => {
        const text = typeof r?.question === 'object' && r?.question !== null
          ? (r.question.question || r.question.text || '')
          : (typeof r?.question === 'string' ? r.question : (typeof r === 'string' ? r : ''));
        return String(text)
          .replace(/[\r\n\t]/g, ' ')
          .replace(/["\\]/g, '')
          .trim()
          .slice(0, MAX_QUESTION_LEN);
      })
      .filter(Boolean);

    // Normalize previousScores from req.body or previousResponses
    const rawScores = Array.isArray(previousScores)
      ? previousScores
      : safeResponses.map(r => r?.score ?? r?.scores?.overall ?? r?.performance?.score);
    const safeScores = (Array.isArray(rawScores) ? rawScores : [])
      .map(s => (typeof s === 'number' ? s : Number(s?.score ?? s?.overall ?? s)))
      .filter(Number.isFinite)
      .slice(-10);

    // Normalize previousTopics from req.body or previousResponses
    const rawTopics = Array.isArray(previousTopics)
      ? previousTopics
      : safeResponses.map(r => r?.topic ?? r?.question?.topic ?? r?.category);
    const safeTopics = (Array.isArray(rawTopics) ? rawTopics : [])
      .map(t => String(t || '').replace(/[\r\n\t]/g, ' ').replace(/["\\]/g, '').trim().slice(0, 100))
      .filter(Boolean)
      .slice(-10);

    // Resolve dynamic difficulty level based on candidate score trends before calling question generation
    const resolvedDifficulty = resolveDynamicDifficulty(difficulty, safeScores, type);

    const aiQuestion = await generateAIQuestion(type, resolvedDifficulty, previousQuestions, {
      previousTopics: safeTopics,
      previousScores: safeScores,
      usedProblemIds,
    });

    let selectedQuestion = null;
    if (aiQuestion) {
      const qText = aiQuestion.question || '';
      const pid = aiQuestion.problem_id || aiQuestion.problemId || aiQuestion.id || `q_${crypto.createHash('md5').update(qText).digest('hex').slice(0, 10)}`;
      aiQuestion.problem_id = pid;
      aiQuestion.problemId = pid;
      selectedQuestion = aiQuestion;
    } else {
      const questions = getFallbackQuestions(type, resolvedDifficulty);
      const unusedFallback = questions.filter(q => {
        const qId = q.problem_id || q.problemId || `q_${crypto.createHash('md5').update(q.question || '').digest('hex').slice(0, 10)}`;
        q.problem_id = qId;
        q.problemId = qId;
        return !usedProblemIds.includes(qId);
      });
      const pool = unusedFallback.length > 0 ? unusedFallback : questions;
      const randomQuestion = pool[crypto.randomInt(pool.length)];
      const pid = randomQuestion.problem_id || randomQuestion.problemId || `q_${crypto.createHash('md5').update(randomQuestion.question || '').digest('hex').slice(0, 10)}`;
      randomQuestion.problem_id = pid;
      randomQuestion.problemId = pid;
      selectedQuestion = randomQuestion;
    }

    const selectedProblemId = selectedQuestion?.problem_id || selectedQuestion?.problemId || null;
    const updatedUsedProblemIds = selectedProblemId
      ? Array.from(new Set([...usedProblemIds, selectedProblemId]))
      : usedProblemIds;

    res.json({
      question: selectedQuestion,
      problemId: selectedProblemId,
      usedProblemIds: updatedUsedProblemIds,
      difficulty: resolvedDifficulty,
    });
  } catch (error) {
    console.error('Error getting next question:', error);
    res.status(500).json({
      error: 'Failed to get next question',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.post('/classify-answer', (req, res, next) => {
  if (req.headers.authorization || req.headers.cookie) {
    return authenticateToken(req, res, next);
  }
  next();
}, (req, res) => {
  try {
    const { answer, response, candidateResponse, text, question, previousQuestion, interviewType } = req.body || {};
    const answerText = answer || response || candidateResponse || text || '';
    const result = classifyCandidateAnswer(answerText, {
      question,
      previousQuestion,
      interviewType,
    });
    res.json(result);
  } catch (error) {
    console.error('Error classifying answer turn:', error);
    res.status(500).json({
      error: 'Failed to classify answer',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.post('/suggestion', (req, res, next) => {
  if (req.headers.authorization || req.headers.cookie) {
    return authenticateToken(req, res, next);
  }
  next();
}, (req, res) => {
  try {
    const {
      interviewType = 'dsa',
      stage = 'technical',
      missingAreas = [],
      problemStatement = '',
      turnNumber = 1,
      silenceDurationSec = 0,
      stuckLevel = 0,
      tier = null,
      weakestDimension = null,
    } = req.body || {};

    const thresholdSec = ProactiveSuggestionService.getSilenceThreshold(stage);
    const isSilenceExceeded = ProactiveSuggestionService.isSilenceThresholdExceeded(stage, silenceDurationSec);
    const suggestions = ProactiveSuggestionService.getProactiveSuggestions({
      interviewType,
      stage,
      missingAreas,
      problemStatement,
      turnNumber,
      silenceDurationSec,
      stuckLevel,
      tier,
      weakestDimension,
    });

    res.json({
      success: true,
      silenceThresholdSec: thresholdSec,
      isSilenceExceeded,
      suggestions,
    });
  } catch (error) {
    console.error('Error generating proactive suggestions:', error);
    res.status(500).json({
      error: 'Failed to generate proactive suggestion',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.post('/tiered-hint', (req, res, next) => {
  if (req.headers.authorization || req.headers.cookie) {
    return authenticateToken(req, res, next);
  }
  next();
}, (req, res) => {
  try {
    const {
      tier = 1,
      interviewType = 'dsa',
      stage = 'technical',
      missingAreas = [],
      problemStatement = '',
      weakestDimension = null,
      stuckCount = 0,
    } = req.body || {};

    const hintPayload = ProactiveSuggestionService.generateTieredSuggestion({
      tier,
      interviewType,
      stage,
      missingAreas,
      problemStatement,
      weakestDimension,
      stuckCount,
    });

    res.json({
      success: true,
      tier,
      hint: hintPayload,
    });
  } catch (error) {
    console.error('Error generating tiered hint:', error);
    res.status(500).json({
      error: 'Failed to generate tiered hint',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.post('/complete', authenticateToken, async (req, res) => {
  try {
    const { duration, responses } = req.body || {};
    const type = req.body?.type || req.body?.mode;
    const difficulty = req.body?.difficulty || 'medium';

    const validTypes = ['technical', 'behavioral', 'hr', 'system-design', 'coding', 'dsa', 'company', 'fresher', 'mixed'];
    if (!type || !validTypes.includes(type)) {
      return res.status(400).json({
        error: 'Invalid interview type',
        validTypes,
        received: type
      });
    }

    const validDifficulties = ['easy', 'medium', 'hard', 'adaptive', 'calibrated'];
    if (!difficulty || !validDifficulties.includes(difficulty)) {
      return res.status(400).json({
        error: 'Invalid difficulty level',
        validDifficulties,
        received: difficulty
      });
    }

    if (!Array.isArray(responses)) {
      return res.status(400).json({
        error: 'Responses must be an array'
      });
    }

    // AI4: Validate duration (non-negative, finite integer, capped at 86400 seconds / 24 hours)
    const parsedDuration = Number(duration);
    const sanitizedDuration = Number.isFinite(parsedDuration)
      ? Math.min(86400, Math.max(0, Math.round(parsedDuration)))
      : 0;

    // AI3: Cap responses array size and sanitize/truncate entries
    const MAX_RESPONSES = 25;
    const MAX_RESPONSE_ANSWER_LENGTH = 1000;
    const MAX_RESPONSE_QUESTION_LENGTH = 300;

    const safeResponses = responses.slice(0, MAX_RESPONSES).map(r => {
      if (!r || typeof r !== 'object') return { question: 'Unknown', answer: '' };
      const qText = typeof r.question === 'object' && r.question !== null
        ? (r.question.question || r.question.text || 'Unknown')
        : (typeof r.question === 'string' ? r.question : 'Unknown');
      const aText = typeof r.answer === 'string' ? r.answer : (typeof r.response === 'string' ? r.response : '');

      return {
        ...r,
        question: typeof r.question === 'object' && r.question !== null
          ? { ...r.question, question: String(qText).slice(0, MAX_RESPONSE_QUESTION_LENGTH) }
          : String(qText).slice(0, MAX_RESPONSE_QUESTION_LENGTH),
        answer: String(aText).slice(0, MAX_RESPONSE_ANSWER_LENGTH),
        response: String(aText).slice(0, MAX_RESPONSE_ANSWER_LENGTH),
      };
    });

    let scores;

    if (groq && safeResponses.length > 0) {
      try {
        const responseSummary = safeResponses.map((r, i) => {
          const q = typeof r.question === 'object' && r.question !== null ? (r.question.question || 'Unknown') : r.question;
          const a = r.answer || '(no response)';
          return `Q${i + 1}: ${q}\nA: ${a}`;
        }).join('\n\n');

        const evalModel = process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b';
        if (!quotaGuard.canUseModel(evalModel, 500).allowed) {
          throw new Error('Scoring quota exhausted');
        }
        const completion = await aiCallWithRetry({
          operation: () => groq.chat.completions.create({
            model: evalModel,
            ...(evalModel.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
            messages: [
              {
                role: 'system',
                content: 'You are an expert interview evaluator. Score candidate interview responses on a 0-100 scale. Be fair but rigorous (depth, clarity, technical accuracy, STAR structure for behavioral; short/empty answers score lower). Respond ONLY with valid JSON containing: overall, communication, technical, problemSolving.'
              },
              {
                role: 'user',
                content: `Interview type: ${type} | Difficulty: ${difficulty}\n\nEvaluate these interview responses:\n\n${responseSummary}`
              }
            ],
            response_format: { type: 'json_object' },
            max_tokens: 400,
          }),
          timeoutMs: 12000,
          maxRetries: 1,
          baseDelayMs: 250,
        });
        quotaGuard.recordUsage({
          provider: 'groq',
          model: evalModel,
          promptTokens: completion.usage?.prompt_tokens || 0,
          completionTokens: completion.usage?.completion_tokens || 0,
          totalTokens: completion.usage?.total_tokens || null,
          userId: req.user?.id || null,
          countTurn: false,
        });

        let aiScores;
        try {
          const raw = stripReasoningTokens(completion.choices?.[0]?.message?.content || '');
          aiScores = JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, ''));
        } catch {
          aiScores = null;
        }
        if (aiScores) {
          scores = {
            overall: Math.max(0, Math.min(100, Math.round(aiScores.overall || 50))),
            communication: Math.max(0, Math.min(100, Math.round(aiScores.communication || 50))),
            technical: Math.max(0, Math.min(100, Math.round(aiScores.technical || 50))),
            problemSolving: Math.max(0, Math.min(100, Math.round(aiScores.problemSolving || 50)))
          };
        }
      } catch (aiError) {
        console.error('AI scoring failed, using heuristic:', aiError.message);
        scores = null;
      }
    }

    if (!scores) {
      const totalResponses = safeResponses.length;
      const answeredResponses = safeResponses.filter(r =>
        (r.answer || r.response || '').trim().length > 20
      );
      const avgLength = answeredResponses.length > 0
        ? answeredResponses.reduce((sum, r) => sum + (r.answer || r.response || '').length, 0) / answeredResponses.length
        : 0;

      const completionRate = totalResponses > 0 ? answeredResponses.length / totalResponses : 0;
      const baseScore = Math.round(completionRate * 60 + 20);
      const detailBonus = Math.min(15, Math.round(avgLength / 50));
      const difficultyMod = difficulty === 'hard' ? -5 : difficulty === 'easy' ? 5 : 0;
      const heuristicScore = Math.max(0, Math.min(100, baseScore + detailBonus + difficultyMod));

      scores = {
        overall: heuristicScore,
        communication: Math.max(0, Math.min(100, heuristicScore + (avgLength > 100 ? 5 : -5))),
        technical: Math.max(0, Math.min(100, heuristicScore - 3)),
        problemSolving: Math.max(0, Math.min(100, heuristicScore - 2))
      };
    }

    const { data, error } = await supabaseAdmin
      .from('mock_interviews')
      .insert({
        user_id: req.user.id,
        interview_type: type,
        difficulty,
        duration: sanitizedDuration,
        questions: safeResponses.map(r => r.question),
        responses: safeResponses,
        overall_score: scores.overall,
        communication_score: scores.communication,
        technical_score: scores.technical,
        problem_solving_score: scores.problemSolving,
        completed_at: new Date().toISOString()
      })
      .select('id')
      .single();

    if (error) throw error;

    res.json({
      interviewId: data.id,
      scores
    });
  } catch (error) {
    console.error('Error completing interview:', error);
    res.status(500).json({
      error: 'Failed to complete interview',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.get('/history', authenticateToken, async (req, res) => {
  try {
    const requestedLimit = parseInt(req.query.limit, 10);
    const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(50, requestedLimit)
      : 20;

    const { data: mockData } = await supabaseAdmin
      .from('mock_interviews')
      .select('id, interview_type, difficulty, duration, overall_score, completed_at, company, role')
      .eq('user_id', req.user.id)
      .is('source_interview_session_id', null)
      .order('completed_at', { ascending: false })
      .limit(limit);

    const { data: sessData } = await supabaseAdmin
      .from('interview_sessions')
      .select('id, session_id, interview_type, difficulty_level, company_focus, interview_score, performance_metrics, completed_at, created_at')
      .eq('user_id', req.user.id)
      .order('completed_at', { ascending: false })
      .limit(limit);

    let interviews = [];
    if (sessData && sessData.length > 0) {
      interviews = sessData.map(s => {
        const pm = s.performance_metrics || {};
        return {
          id: s.id,
          type: pm.stage || s.interview_type || 'technical',
          interview_type: pm.stage || s.interview_type || 'technical',
          difficulty: s.difficulty_level || pm.difficulty || 'medium',
          duration: pm.duration || null,
          overall_score: s.interview_score ?? pm.overallScore ?? 0,
          score: s.interview_score ?? pm.overallScore ?? 0,
          completed_at: s.completed_at || s.created_at,
          created_at: s.created_at || s.completed_at,
          company: s.company_focus || pm.company || 'General',
          role: pm.role || 'Software Engineer'
        };
      });
    }

    if (mockData && mockData.length > 0) {
      const mockMapped = mockData.map(m => ({
        id: m.id,
        type: m.interview_type || 'technical',
        interview_type: m.interview_type || 'technical',
        difficulty: m.difficulty || 'medium',
        duration: m.duration || null,
        overall_score: m.overall_score || 0,
        score: m.overall_score || 0,
        completed_at: m.completed_at,
        created_at: m.completed_at,
        company: m.company || 'General',
        role: m.role || 'Software Engineer'
      }));
      interviews = [...interviews, ...mockMapped];
    }

    // AI7: Sort merged results and apply final limit cap so result does not exceed limit (e.g. 20)
    interviews.sort((a, b) => new Date(b.completed_at || 0) - new Date(a.completed_at || 0));
    const cappedInterviews = interviews.slice(0, limit);

    res.json({ interviews: cappedInterviews });
  } catch (error) {
    console.error('Error fetching interview history:', error);
    res.status(500).json({
      error: 'Failed to fetch history',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.get('/sessions', authenticateToken, async (req, res) => {
  const userId = req.user?.id;
  const { limit = 20, offset = 0 } = req.query;
  const parsedLimit = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
  const parsedOffset = Math.max(0, parseInt(offset, 10) || 0);

  try {
    let sessions = [];
    const { data, error } = await supabaseAdmin
      .from('interview_sessions')
      .select('id, session_id, interview_type, company_focus, difficulty_level, interview_score, performance_metrics, completed_at, created_at')
      .eq('user_id', userId)
      .order('completed_at', { ascending: false })
      .range(parsedOffset, parsedOffset + parsedLimit - 1);

    if (!error && Array.isArray(data) && data.length > 0) {
      sessions = data.map(s => {
        const pm = s.performance_metrics || {};
        return {
          id: s.id,
          session_id: s.session_id,
          session_type: pm.sessionType || 'single',
          company: s.company_focus || pm.company || 'General',
          role: pm.role || 'Software Engineer',
          stage: pm.stage || s.interview_type || 'Technical',
          difficulty: s.difficulty_level || pm.difficulty || 'medium',
          score: s.interview_score ?? pm.overallScore ?? null,
          overall_score: s.interview_score ?? pm.overallScore ?? null,
          completed_at: s.completed_at || s.created_at || null,
          created_at: s.created_at || s.completed_at || null,
          createdAt: s.completed_at || s.created_at || null,
        };
      });
    } else {
      const { data: mockData } = await supabaseAdmin
        .from('mock_interviews')
        .select('id, interview_type, difficulty, duration, overall_score, completed_at, started_at')
        .eq('user_id', userId)
        .order('completed_at', { ascending: false })
        .range(parsedOffset, parsedOffset + parsedLimit - 1);
      sessions = mockData || [];
    }

    const normalized = sessions.map(s => ({
      ...s,
      score: s.overall_score ?? s.score ?? null,
      overall_score: s.overall_score ?? s.score ?? null,
      createdAt: s.completed_at || s.started_at || s.created_at || null,
      created_at: s.completed_at || s.started_at || s.created_at || null,
    }));

    res.json({ sessions: normalized, data: normalized });
  } catch (error) {
    console.error('List interview sessions error:', error.message);
    res.status(500).json({ error: 'Failed to fetch sessions' });
  }
});

router.get('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const rawId = String(id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
      return res.status(400).json({ error: 'Invalid session ID format' });
    }
    const cleanId = rawId.replace(/^(interview_session_|mock_interview_)/, '');
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cleanId);
    const isNumeric = /^\d+$/.test(cleanId);

    let interviewData = null;

    // 1. If cleanId is UUID or alphanumeric session string, query interview_sessions first
    if (isUuid || !isNumeric) {
      let query = supabaseAdmin.from('interview_sessions').select('*').eq('user_id', req.user.id);
      if (isUuid) {
        query = query.eq('id', cleanId);
      } else if (cleanId === rawId) {
        query = query.eq('session_id', cleanId);
      } else {
        query = query.in('session_id', [cleanId, rawId]);
      }
      const { data: sessionData, error: sessionError } = await query.maybeSingle();
      if (!sessionError && sessionData) {
        const pm = sessionData.performance_metrics || {};
        interviewData = {
          id: sessionData.id,
          session_id: sessionData.session_id,
          company: sessionData.company_focus || pm.company || 'General',
          role: pm.role || 'Software Engineer',
          stage: pm.stage || sessionData.interview_type || 'Technical',
          difficulty: sessionData.difficulty_level || pm.difficulty || 'medium',
          score: sessionData.interview_score ?? pm.overallScore ?? 0,
          overall_score: sessionData.interview_score ?? pm.overallScore ?? 0,
          feedback: sessionData.recommendations || pm.summaryData?.summary || pm.summaryData?.feedback || '',
          transcript: sessionData.transcript || [],
          created_at: sessionData.created_at,
          ...sessionData,
        };
      }
    }

    // 2. Fall back to mock_interviews if numeric or not found in interview_sessions
    if (!interviewData && isNumeric) {
      const { data, error } = await supabaseAdmin
        .from('mock_interviews')
        .select('*')
        .eq('id', Number(cleanId))
        .eq('user_id', req.user.id)
        .single();

      if (!error && data) {
        interviewData = data;
      }
    }

    if (!interviewData) {
      return res.status(404).json({ error: 'Interview not found' });
    }

    res.json({ interview: interviewData, data: interviewData });
  } catch (error) {
    console.error('Error fetching interview:', error);
    res.status(500).json({
      error: 'Failed to fetch interview',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

router.post('/:id/survey', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const rawId = String(id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
      return res.status(400).json({ error: 'Invalid session ID format' });
    }
    const survey = req.body?.survey !== undefined ? req.body.survey : req.body;
    if (!survey || typeof survey !== 'object' || Array.isArray(survey)) {
      return res.status(400).json({ error: 'Invalid survey payload: must be an object' });
    }
    interviewTelemetryService.logEvent('interview.survey.submitted', {
      sessionId: rawId,
      userId: req.user?.id,
      survey,
    });
    await interviewTelemetryService.flushEvents(rawId);
    res.json({ success: true, message: 'Survey recorded' });
  } catch (error) {
    console.error('Record survey error:', error.message);
    res.status(500).json({ error: 'Failed to record survey' });
  }
});

router.post('/:id/turn-flags', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const rawId = String(id || '').trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(rawId)) {
      return res.status(400).json({ error: 'Invalid session ID format' });
    }
    const turnFlags = req.body?.turnFlags !== undefined ? req.body.turnFlags : req.body;
    if (!turnFlags || typeof turnFlags !== 'object' || Array.isArray(turnFlags)) {
      return res.status(400).json({ error: 'Invalid turn flags payload: must be an object' });
    }
    interviewTelemetryService.logEvent('interview.turn_flags.submitted', {
      sessionId: rawId,
      userId: req.user?.id,
      turnFlags,
    });
    await interviewTelemetryService.flushEvents(rawId);
    res.json({ success: true, message: 'Turn flags recorded' });
  } catch (error) {
    console.error('Record turn flags error:', error.message);
    res.status(500).json({ error: 'Failed to record turn flags' });
  }
});

router.delete('/:id', authenticateToken, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;
    await deleteSavedInterview(supabaseAdmin, userId, id);

    res.json({ success: true, deleted: true });
  } catch (error) {
    console.error('Delete interview error:', error.message);
    res.status(500).json({
      error: 'Failed to delete interview',
      ...(process.env.NODE_ENV === 'development' ? { message: error.message } : {})
    });
  }
});

export { resolveDynamicDifficulty, classifyCandidateAnswer };
export default router;

