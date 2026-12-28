import { randomUUID } from 'crypto';
import { createLogger } from '../../utils/structuredLogger.js';
import { supabaseAdmin } from '../../db/supabaseClient.js';
import { canMakeRequest, recordRequest } from '../../utils/rateLimitBudget.js';
import { quotaGuard } from '../quotaGuard.js';
import { geminiAi, MODEL_CONFIG } from './geminiConfig.js';

const logger = createLogger('AIService-CodeReview');

/**
 * Feature 1: AI Code Review Service
 * Analyzes submitted code and provides detailed feedback
 */
export class CodeReviewService {
  static async analyzeCode(userId, problemId, code, language = 'javascript', requestId = null) {
    const startTime = Date.now();

    try {
      logger.info('Code review initiated', {
        userId,
        problemId,
        language,
        codeLength: code.length,
        requestId,
      });

      const reviewPrompt = this._buildCodeReviewPrompt(code, language, problemId);

      let response = null;
      let reviewContent = '';

      const codeBudget = canMakeRequest('gemini');
      const qgCheck = quotaGuard.canUseModel(MODEL_CONFIG.model, 1000);
      if (!geminiAi || !codeBudget.allowed || !qgCheck.allowed) {
        logger.info('Code review: Gemini unavailable or budget exhausted, using fallback', {
          reason: codeBudget.reason || 'No Gemini API key',
        });
      } else {
        try {
          recordRequest('gemini');
          response = await geminiAi.models.generateContent({
            model: MODEL_CONFIG.model,
            contents: reviewPrompt,
            config: {
              temperature: MODEL_CONFIG.temperature,
              maxOutputTokens: MODEL_CONFIG.max_tokens,
              responseMimeType: 'application/json',
            },
          });
          const usageMeta = response?.usageMetadata || {};
          quotaGuard.recordUsage({ provider: 'gemini', model: MODEL_CONFIG.model, promptTokens: Number(usageMeta.promptTokenCount) || 0, completionTokens: Number(usageMeta.candidatesTokenCount) || 0, totalTokens: Number(usageMeta.totalTokenCount) || 1000, userId, countTurn: false });
          reviewContent = response.text || '';
        } catch (error) {
          logger.warn('Gemini unavailable for code review; using fallback analysis', {
            userId,
            problemId,
            requestId,
            error: error.message,
          });
        }
      }

      if (!reviewContent) {
        reviewContent = JSON.stringify({
          timeComplexity: 'Not determined',
          spaceComplexity: 'Not determined',
          complexityAnalysis: 'Fallback analysis used because AI provider was unavailable or budget exhausted.',
          optimizationSuggestions: [
            {
              title: 'Add explicit edge-case checks',
              description: 'Handle empty input, null input, and duplicate-heavy scenarios explicitly.',
              severity: 'medium',
              codeExample: '',
            },
          ],
          edgeCasesCovered: { found: [], missed: ['empty input', 'single element input'] },
          patternsIdentified: [],
          patternExplanations: {},
          refactoringHints: 'Extract helper functions and improve variable naming for readability.',
          referenceSolutionApproach: 'Use a straightforward linear scan with clear guard conditions first.',
          testCasesRecommendations: [],
          communicationScore: 70,
          correctnessScore: 70,
          efficiencyScore: 70,
          overallScore: 70,
        });
      }

      const parsedReview = this._parseReviewResponse(reviewContent);

      let reviewRecord = null;
      const { data: persistedReview, error: saveError } = await supabaseAdmin
        .from('code_review_sessions')
        .insert({
          user_id: userId,
          problem_id: problemId,
          submitted_code: code,
          language,
          time_complexity: parsedReview.timeComplexity,
          space_complexity: parsedReview.spaceComplexity,
          complexity_analysis: parsedReview.complexityAnalysis,
          optimization_suggestions: parsedReview.optimizationSuggestions,
          edge_cases_covered: parsedReview.edgeCasesCovered,
          patterns_identified: parsedReview.patternsIdentified,
          pattern_explanations: parsedReview.patternExplanations,
          refactoring_hints: parsedReview.refactoringHints,
          reference_solution_approach: parsedReview.referenceSolutionApproach,
          test_cases_recommendations: parsedReview.testCasesRecommendations,
          communication_score: parsedReview.communicationScore,
          correctness_score: parsedReview.correctnessScore,
          efficiency_score: parsedReview.efficiencyScore,
          overall_score: parsedReview.overallScore,
          ai_model_version: MODEL_CONFIG.model,
          processing_time_ms: Date.now() - startTime,
        })
        .select()
        .single();

      if (saveError) {
        logger.warn('Failed to persist code review; returning non-persisted fallback payload', {
          userId,
          problemId,
          requestId,
          error: saveError.message,
          code: saveError.code,
        });
        reviewRecord = {
          id: randomUUID(),
          user_id: userId,
          problem_id: problemId,
          submitted_code: code,
          language,
          time_complexity: parsedReview.timeComplexity,
          space_complexity: parsedReview.spaceComplexity,
          complexity_analysis: parsedReview.complexityAnalysis,
          optimization_suggestions: parsedReview.optimizationSuggestions,
          edge_cases_covered: parsedReview.edgeCasesCovered,
          patterns_identified: parsedReview.patternsIdentified,
          pattern_explanations: parsedReview.patternExplanations,
          refactoring_hints: parsedReview.refactoringHints,
          reference_solution_approach: parsedReview.referenceSolutionApproach,
          test_cases_recommendations: parsedReview.testCasesRecommendations,
          communication_score: parsedReview.communicationScore,
          correctness_score: parsedReview.correctnessScore,
          efficiency_score: parsedReview.efficiencyScore,
          overall_score: parsedReview.overallScore,
          ai_model_version: MODEL_CONFIG.model,
          processing_time_ms: Date.now() - startTime,
          created_at: new Date().toISOString(),
          persisted: false,
        };
      } else {
        reviewRecord = persistedReview;
      }

      const usage = response?.usageMetadata ? {
        prompt_tokens: response.usageMetadata.promptTokenCount,
        completion_tokens: response.usageMetadata.candidatesTokenCount,
        total_tokens: response.usageMetadata.totalTokenCount,
      } : null;
      await this._logAIServiceUsage(userId, 'code_review', reviewRecord.id, usage, Date.now() - startTime, requestId);

      logger.info('Code review completed', {
        userId,
        reviewId: reviewRecord.id,
        processingTimeMs: Date.now() - startTime,
        requestId,
        overallScore: parsedReview.overallScore,
      });

      return reviewRecord;
    } catch (error) {
      logger.error('Code review failed', {
        userId,
        problemId,
        error: error.message,
        requestId,
      });
      throw error;
    }
  }

  static _buildCodeReviewPrompt(code, language, problemId) {
    return `You are an expert code reviewer for Data Structures and Algorithms problems.

Analyze the following ${language} code and provide a comprehensive review.

PROBLEM ID: ${problemId}
SUBMITTED CODE:
\`\`\`${language}
${code}
\`\`\`

Please provide your analysis in the following JSON format (return ONLY valid JSON):
{
  "timeComplexity": "O(n log n) or appropriate complexity",
  "spaceComplexity": "O(n) or appropriate complexity",
  "complexityAnalysis": "Detailed explanation of why these complexities",
  "optimizationSuggestions": [
    {
      "title": "Brief suggestion title",
      "description": "Detailed explanation of what to improve",
      "severity": "low|medium|high",
      "codeExample": "Show how to fix it"
    }
  ],
  "edgeCasesCovered": {
    "found": ["edge case 1", "edge case 2"],
    "missed": ["potential edge case they didn't handle"]
  },
  "patternsIdentified": ["sliding window", "two pointer", "dp"],
  "patternExplanations": {
    "sliding window": "Why this pattern applies here..."
  },
  "refactoringHints": "Suggestions for making code more readable",
  "referenceSolutionApproach": "Alternative high-level approach",
  "testCasesRecommendations": [
    {
      "testCase": "Example input",
      "expectedOutput": "What should happen",
      "why": "Why this is important to test"
    }
  ],
  "communicationScore": 75,
  "correctnessScore": 90,
  "efficiencyScore": 70,
  "overallScore": 80,
  "strengths": ["What they did well"],
  "improvements": ["What needs work"]
}`;
  }

  static _parseReviewResponse(content) {
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) {
        throw new Error('No JSON found in response');
      }

      const parsed = JSON.parse(jsonMatch[0]);

      return {
        timeComplexity: parsed.timeComplexity || 'Not determined',
        spaceComplexity: parsed.spaceComplexity || 'Not determined',
        complexityAnalysis: parsed.complexityAnalysis || '',
        optimizationSuggestions: parsed.optimizationSuggestions || [],
        edgeCasesCovered: parsed.edgeCasesCovered || { found: [], missed: [] },
        patternsIdentified: parsed.patternsIdentified || [],
        patternExplanations: parsed.patternExplanations || {},
        refactoringHints: parsed.refactoringHints || '',
        referenceSolutionApproach: parsed.referenceSolutionApproach || '',
        testCasesRecommendations: parsed.testCasesRecommendations || [],
        communicationScore: Math.min(100, Math.max(0, parsed.communicationScore || 75)),
        correctnessScore: Math.min(100, Math.max(0, parsed.correctnessScore || 75)),
        efficiencyScore: Math.min(100, Math.max(0, parsed.efficiencyScore || 75)),
        overallScore: Math.min(100, Math.max(0, parsed.overallScore || 75)),
      };
    } catch (error) {
      logger.error('Failed to parse review response', { error: error.message });
      return {
        timeComplexity: 'Error parsing',
        spaceComplexity: 'Error parsing',
        complexityAnalysis: 'Analysis failed',
        optimizationSuggestions: [],
        edgeCasesCovered: { found: [], missed: [] },
        patternsIdentified: [],
        patternExplanations: {},
        refactoringHints: '',
        referenceSolutionApproach: '',
        testCasesRecommendations: [],
        communicationScore: 50,
        correctnessScore: 50,
        efficiencyScore: 50,
        overallScore: 50,
      };
    }
  }

  static async _logAIServiceUsage(userId, featureType, sessionId, usage, latencyMs, requestId) {
    try {
      await supabaseAdmin
        .from('ai_service_logs')
        .insert({
          feature_type: featureType,
          session_id: sessionId,
          user_id: userId,
          request_id: requestId,
          model_used: MODEL_CONFIG.model,
          prompt_tokens: usage?.prompt_tokens || 0,
          completion_tokens: usage?.completion_tokens || 0,
          total_tokens: usage?.total_tokens || 0,
          latency_ms: latencyMs,
          status: 'success',
        });
    } catch (error) {
      logger.warn('Failed to log AI service usage', { error: error.message });
    }
  }
}
