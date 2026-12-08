import NodeCache from 'node-cache';
import { InterviewSimulatorService } from './aiService.js';

// Initialize cache with 10 minute TTL for interview data
const interviewCache = new NodeCache({ stdTTL: 600, checkperiod: 630 });

/**
 * Cached Interview Service
 * Wraps the InterviewSimulatorService with caching functionality
 */
export class CachedInterviewService {
  /**
   * Get interview session with caching
   */
  static async getInterviewSession(sessionId, userId) {
    // Try to get from cache first
    const cacheKey = `interview_session_${sessionId}`;
    const cachedSession = interviewCache.get(cacheKey);
    const cachedOwner = cachedSession?.user_id ?? cachedSession?.userId;

    if (cachedSession && cachedOwner === userId) {
      return cachedSession;
    }

    // If not in cache, get from the original service
    const session = await InterviewSimulatorService.getInterviewSession(sessionId, userId);

    // Cache the result with unified user_id
    const normalized = session ? { ...session, user_id: session.user_id ?? session.userId ?? userId } : session;
    interviewCache.set(cacheKey, normalized);

    return normalized;
  }

  /**
   * Initialize interview with caching
   */
  static async initializeInterview(
    userId,
    interviewType = 'dsa',
    difficulty = 'medium',
    companyFocus = null,
    requestId = null,
    interviewMode = null,
    totalQuestions = null
  ) {
    const result = await InterviewSimulatorService.initializeInterview(
      userId,
      interviewType,
      difficulty,
      companyFocus,
      requestId,
      interviewMode,
      totalQuestions
    );

    // Cache the full session when available, with unified user_id
    const cacheKey = `interview_session_${result.sessionId}`;
    try {
      const fullSession = await InterviewSimulatorService.getInterviewSession(result.sessionId, userId);
      interviewCache.set(cacheKey, {
        ...fullSession,
        user_id: fullSession?.user_id ?? userId,
        userId,
      });
    } catch {
      interviewCache.set(cacheKey, {
        id: result.sessionId,
        sessionId: result.sessionId,
        user_id: userId,
        userId,
        interview_type: interviewType,
        difficulty_level: difficulty,
        company_focus: companyFocus,
        stage: result.stage,
        stageLabel: result.stageLabel,
      });
    }

    return result;
  }

  /**
   * Process interview response with caching
   */
  static async processInterviewResponse(sessionId, userId, candidateResponse, requestId = null, interviewMode = null) {
    try {
      const result = await InterviewSimulatorService.processInterviewResponse(
        sessionId,
        userId,
        candidateResponse,
        requestId,
        interviewMode
      );

      // Update cache with latest full session state
      const cacheKey = `interview_session_${sessionId}`;
      try {
        const updatedSession = await InterviewSimulatorService.getInterviewSession(sessionId, userId);
        interviewCache.set(cacheKey, {
          ...updatedSession,
          user_id: updatedSession?.user_id ?? userId,
          userId,
          stage: result.stage,
          stageLabel: result.stageLabel,
          current_scores: result.current_scores,
          continueInterview: result.continueInterview,
        });
      } catch {
        const existing = interviewCache.get(cacheKey) || {};
        interviewCache.set(cacheKey, {
          ...existing,
          id: sessionId,
          sessionId,
          user_id: userId,
          userId,
          stage: result.stage,
          stageLabel: result.stageLabel,
          current_scores: result.current_scores,
          continueInterview: result.continueInterview,
        });
      }

      return result;
    } catch (_error) {
      // Return graceful fallback response
      return {
        interviewerMessage: "I'm having trouble processing your response. Could you rephrase?",
        feedback: 'Response processing temporarily unavailable. Please try again.',
        clarifications: [],
        hints: [],
        encouragement: 'No worries, let\'s try again.',
        continueInterview: true,
        fallback: true,
        error: true
      };
    }
  }
  
  /**
   * Complete interview and remove from cache
   */
  static async completeInterview(sessionId, userId, requestId = null) {
    const result = await InterviewSimulatorService.completeInterview(sessionId, userId, requestId);
    
    // Remove from cache since interview is completed
    const cacheKey = `interview_session_${sessionId}`;
    interviewCache.del(cacheKey);
    
    return result;
  }
  
  /**
   * Get cached session if available
   */
  static getCachedSession(sessionId) {
    return interviewCache.get(`interview_session_${sessionId}`);
  }
  
  /**
   * Clear session from cache
   */
  static clearCachedSession(sessionId) {
    const cacheKey = `interview_session_${sessionId}`;
    return interviewCache.del(cacheKey);
  }
}