import { getFilteredQuestions } from './companyQuestionService.ts';
import { sanitizeHeadline, sanitizeList, sanitizeDocumentForPrompt } from '../utils/promptInjectionGuard.js';

const STAGE_TO_COMPANY_STAGE = {
  intake: 'Technical',
  warmup: 'Technical',
  technical: 'Technical',
  followup: 'Technical',
  challenge: 'Technical',
  feedback: 'HR',
};

// Behavioral/HR interviews should pull from Behavioral/HR question banks, not Technical
const STAGE_TO_COMPANY_STAGE_BEHAVIORAL = {
  intake: 'Behavioral',
  warmup: 'Behavioral',
  technical: 'Behavioral',
  followup: 'Behavioral',
  challenge: 'Behavioral',
  feedback: 'HR',
};

const STAGE_TO_COMPANY_STAGE_HR = {
  intake: 'HR',
  warmup: 'HR',
  technical: 'HR',
  followup: 'HR',
  challenge: 'HR',
  feedback: 'HR',
};

function getStageMapping(interviewType) {
  const t = String(interviewType || 'dsa').toLowerCase();
  if (t === 'hr') return STAGE_TO_COMPANY_STAGE_HR;
  if (t === 'behavioral') return STAGE_TO_COMPANY_STAGE_BEHAVIORAL;
  return STAGE_TO_COMPANY_STAGE;
}

export const MISSING_AREA_HINTS = {
  'complexity analysis': 'Quantify time and space complexity before concluding the answer.',
  'edge cases': 'Call out at least two edge cases and explain behavior for each.',
  'trade-off discussion': 'Compare at least two approaches and justify the final choice.',
  'STAR structure': 'Structure the answer as Situation → Task → Action → Result.',
  'quantified impact': 'Add specific numbers, percentages, or measurable outcomes.',
  'career motivation': 'Explain what specifically draws you to this role or company.',
  'scalability discussion': 'Discuss how the design handles increased load or traffic.',
};

const normalizeText = (value) => String(value || '').trim();

const normalizeList = (...values) => values
  .flatMap((value) => {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string') return value.split(/[\n,|]/g);
    return [];
  })
  .map((item) => normalizeText(item))
  .filter(Boolean);

const normalizeResumeContext = (resumeContext = {}) => {
  if (!resumeContext || typeof resumeContext !== 'object') {
    return {};
  }

  const candidateHeadline = sanitizeHeadline(
    resumeContext.candidateHeadline ||
    resumeContext.headline ||
    resumeContext.title
  );
  const summary = sanitizeDocumentForPrompt(
    resumeContext.summary ||
    resumeContext.experienceSummary ||
    resumeContext.bio,
    500
  );
  const coreSkills = sanitizeList(Array.from(new Set(normalizeList(resumeContext.coreSkills, resumeContext.skills))), 12, 50);
  const projectHighlights = sanitizeList(Array.from(new Set(normalizeList(resumeContext.projectHighlights, resumeContext.projects))), 8, 120);
  const likelyQuestionAreas = sanitizeList(Array.from(new Set(normalizeList(resumeContext.likelyQuestionAreas, resumeContext.questionAreas))), 8, 100);

  return {
    ...resumeContext,
    candidateHeadline,
    summary,
    coreSkills,
    projectHighlights,
    likelyQuestionAreas,
  };
};

const normalizeDifficulty = (difficulty) => {
  const value = String(difficulty || 'medium').toLowerCase();
  if (value === 'easy') return 'Easy';
  if (value === 'hard') return 'Hard';
  return 'Medium';
};

const buildHintPatterns = (missingAreas = [], resumeContext = {}) => {
  const hints = [];
  const normalizedResumeContext = normalizeResumeContext(resumeContext);

  for (const area of missingAreas) {
    if (MISSING_AREA_HINTS[area]) {
      hints.push(MISSING_AREA_HINTS[area]);
    }
  }

  const skills = [
    ...(Array.isArray(normalizedResumeContext?.coreSkills) ? normalizedResumeContext.coreSkills : []),
  ].slice(0, 3);

  for (const skill of skills) {
    hints.push(`Anchor one example using ${skill} to make the answer concrete.`);
  }

  if (normalizedResumeContext.candidateHeadline) {
    hints.push(`Reference the candidate headline "${normalizedResumeContext.candidateHeadline}" when tailoring the follow-up.`);
  }

  if (normalizedResumeContext.projectHighlights.length > 0) {
    hints.push(`Ask about the strongest project evidence: ${normalizedResumeContext.projectHighlights[0]}.`);
  }

  return Array.from(new Set(hints)).slice(0, 6);
};

const buildFallbackQuestions = ({ company, stage, interviewType, missingAreas = [], limit = 5 }) => {
  const stageName = String(stage || 'technical');
  const typeName = String(interviewType || 'dsa').toLowerCase();
  const areaPrompt = missingAreas.length > 0 ? missingAreas[0] : 'trade-offs';

  let prompts;

  if (typeName === 'behavioral' || typeName === 'hr') {
    prompts = [
      `Tell me about a time you had to influence a decision without formal authority.`,
      `Describe a situation where you faced a significant setback. How did you recover?`,
      `Walk me through a project where you had to collaborate across teams.`,
      `Give an example of when you received tough feedback and how you acted on it.`,
      `What is the most impactful initiative you have led, and how do you measure that impact?`,
      typeName === 'hr'
        ? `What specifically draws you to this role and how does it fit your career trajectory?`
        : `Describe a conflict with a colleague and how you resolved it.`,
    ];
  } else if (typeName === 'system_design' || typeName === 'system-design') {
    prompts = [
      `Walk through the high-level architecture and justify each major component.`,
      `What constraints would you clarify first before designing this system?`,
      `How would your design handle a 10x increase in traffic?`,
      `What are the failure modes and how does your system recover gracefully?`,
      `Compare at least two database choices and explain the trade-offs.`,
      `How would you ensure data consistency across distributed services?`,
    ];
  } else {
    // DSA / default
    prompts = [
      `Walk through your ${stageName} approach step-by-step and justify each decision.`,
      `What constraints would you clarify first for this ${typeName} problem?`,
      `Which edge cases are most likely to break your current approach?`,
      `How would your approach change at 10x scale?`,
      `What is the time and space complexity, and why is it acceptable?`,
      `Give one alternative solution and compare trade-offs against your current plan.`,
      `You mentioned ${areaPrompt}. Expand on it with a concrete example.`,
    ];
  }

  const fallbackRole = (typeName === 'behavioral' || typeName === 'hr') ? 'General' : 'SDE';

  return prompts.slice(0, limit).map((question, index) => ({
    id: `fallback_${index + 1}`,
    company: String(company || 'general').toLowerCase().replace(/\s+/g, '_'),
    role: fallbackRole,
    stage: (typeName === 'hr') ? 'HR' : (typeName === 'behavioral') ? 'Behavioral' : 'Technical',
    difficulty: 'Medium',
    question,
    tags: ['fallback'],
  }));
};

const GROUNDING_CACHE_TTL_MS = 15 * 60 * 1000;
const GROUNDING_CACHE_MAX_ENTRIES = 200;
const groundingQueryCache = new Map();

function getCachedGrounding(key) {
  const entry = groundingQueryCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > GROUNDING_CACHE_TTL_MS) {
    groundingQueryCache.delete(key);
    return null;
  }
  return entry.results;
}

function setCachedGrounding(key, results) {
  if (!Array.isArray(results) || results.length === 0) return;
  if (groundingQueryCache.size >= GROUNDING_CACHE_MAX_ENTRIES) {
    const oldestKey = groundingQueryCache.keys().next().value;
    if (oldestKey !== undefined) groundingQueryCache.delete(oldestKey);
  }
  groundingQueryCache.set(key, { results, ts: Date.now() });
}

export class InterviewGroundingService {
  static async fetchGroundingContext({
    company,
    role = 'SDE',
    difficulty = 'medium',
    stage = 'technical',
    interviewType = 'dsa',
    missingAreas = [],
    resumeContext = {},
    limit = 5,
  } = {}) {
    const startedAt = Date.now();
    const safeLimit = Math.min(8, Math.max(1, Number(limit) || 5));
    const stageMap = getStageMapping(interviewType);
    const normalizedStage = stageMap[stage] || 'Technical';
    const normalizedDifficulty = normalizeDifficulty(difficulty);
    const normalizedResumeContext = normalizeResumeContext(resumeContext);

    const isMultiCategory =
      interviewType === 'mixed' ||
      interviewType === 'hybrid' ||
      interviewType === 'full_stack' ||
      interviewType === 'general';

    const cacheKey = `${String(company || '*').toLowerCase()}|${String(role || '*').toLowerCase()}|${normalizedStage}|${normalizedDifficulty}|${String(interviewType || 'dsa').toLowerCase()}|${safeLimit}`;
    let results = getCachedGrounding(cacheKey);
    if (!results) {
      if (isMultiCategory) {
        const primaryLimit = Math.max(1, Math.ceil(safeLimit * 0.6));
        const secondaryLimit = Math.max(1, safeLimit - primaryLimit);
        const [techQuestions, behavioralQuestions] = await Promise.all([
          getFilteredQuestions(company, role, 'Technical', normalizedDifficulty),
          getFilteredQuestions(company, role, 'Behavioral', normalizedDifficulty),
        ]);
        const combined = [
          ...techQuestions.slice(0, primaryLimit),
          ...behavioralQuestions.slice(0, secondaryLimit),
        ];
        const seen = new Set();
        results = combined.filter((q) => {
          const key = q.id || q.question;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      } else {
        results = await getFilteredQuestions(company, role, normalizedStage, normalizedDifficulty);
      }
      if (results.length === 0) results = await getFilteredQuestions(company, role, null, null);
      if (results.length === 0) results = await getFilteredQuestions(null, role, 'Technical', null);
      setCachedGrounding(cacheKey, results);
    }

    if (results.length === 0) {
      results = buildFallbackQuestions({
        company,
        stage,
        interviewType,
        missingAreas,
        limit: safeLimit,
      });
    }

    const selected = results
      .sort((a, b) => (Number(b.frequencyScore) || 0) - (Number(a.frequencyScore) || 0))
      .slice(0, safeLimit);

    const retrievedQuestions = selected.map((item) => ({
      id: item.id,
      company: item.company,
      role: item.role,
      stage: item.stage,
      difficulty: item.difficulty,
      question: item.question,
      tags: Array.isArray(item.tags) ? item.tags : [],
    }));

    const retrievedExamples = selected
      .map((item) => item.answer || item.theory)
      .filter(Boolean)
      .slice(0, safeLimit);

    const hintPatterns = buildHintPatterns(missingAreas, normalizedResumeContext);

    return {
      source: String(selected[0]?.id || '').startsWith('fallback_') ? 'fallback_templates' : 'company_question_bank',
      query: {
        company: company || null,
        role,
        stage,
        interviewType,
        normalizedStage,
        difficulty: normalizedDifficulty,
        resumeHeadline: normalizedResumeContext.candidateHeadline || null,
        resumeSkills: normalizedResumeContext.coreSkills.slice(0, 5),
      },
      retrievedQuestions,
      retrievedExamples,
      hintPatterns,
      count: retrievedQuestions.length,
      retrievalLatencyMs: Date.now() - startedAt,
    };
  }
}

export default InterviewGroundingService;
