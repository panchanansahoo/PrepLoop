/**
 * Company Interview Coaching & Helper Routes
 *
 * Extracted from interaction.js:
 *  - POST /hint
 *  - POST /rephrase
 *  - POST /nudge
 *  - POST /copilot-suggest
 *  - POST /clarify
 *  - POST /code-review-live
 */
import express from 'express';
import { optionalAuth } from '../../middleware/auth.ts';
import { aiCallWithRetry } from '../../utils/aiClient.js';
import { customInterviewLimiter } from '../../middleware/apiRateLimiter.js';
import { groq, createGroqChatCompletion, safeJsonParse } from './helpers.js';

const router = express.Router();

// ─── Get a hint for current question ───
router.post('/hint', optionalAuth, async (req, res) => {
  const { company, role, stage, currentQuestion, conversationHistory } = req.body || {};

  try {
    if (!groq) {
      return res.json({
        hint: "Try breaking this down step by step. What's the simplest version you could solve first?",
        approach: 'Consider starting with a brute force solution, then optimize.',
        keyTopics: ['Time complexity', 'Space-time tradeoff', 'Edge cases'],
      });
    }

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'system',
              content: `You are a helpful interviewer at ${company}. The candidate is stuck on a ${stage} question for ${role}. 
Give a gentle nudge WITHOUT giving away the answer.

Respond as JSON:
{
  "hint": "A gentle nudge (1-2 sentences)",
  "approach": "Suggested approach without the full answer",
  "keyTopics": ["Topic 1", "Topic 2", "Topic 3"]
}`,
            },
            ...(conversationHistory || []).slice(-4).map((h) => ({
              role: h.role === 'interviewer' ? 'assistant' : 'user',
              content: String(h.content || '').substring(0, 500),
            })),
            { role: 'user', content: `I'm stuck on: "${currentQuestion}". Can you give me a hint?` },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.7,
          max_tokens: 300,
        }),
      timeoutMs: 30000,
      maxRetries: 2,
      baseDelayMs: 250,
    });

    const result = safeJsonParse(completion.choices?.[0]?.message?.content || '');
    if (!result) throw new Error('Failed to parse hint response');
    res.json(result);
  } catch (error) {
    console.error('Hint error:', error.message);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Failed to generate hint' });
  }
});

// ─── Rephrase Interview Question ───
router.post('/rephrase', optionalAuth, async (req, res) => {
  const { question, currentQuestion, company = 'Tech Company', stage = 'Technical' } = req.body || {};
  const targetQuestion = question || currentQuestion;

  try {
    if (!groq || !targetQuestion) {
      return res.status(400).json({ error: 'Missing requirements for rephrase' });
    }

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'system',
              content: `You are an interviewer from ${company} conducting a ${stage} interview.
The candidate is struggling to answer the current question or is silent.
Rephrase the question to be simpler, more direct, and easier to understand.
Do not change the core topic, just make it more approachable.

Output ONLY a JSON object with this shape:
{
  "rephrased": "The simpler version of the question"
}`,
            },
            { role: 'user', content: `Original question: "${targetQuestion}"` },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.7,
          max_tokens: 300,
        }),
      timeoutMs: 8000,
      maxRetries: 2,
      baseDelayMs: 250,
    });

    const result = safeJsonParse(completion.choices?.[0]?.message?.content || '');
    if (!result) throw new Error('Failed to parse rephrase response');
    res.json(result);
  } catch (error) {
    console.error('Rephrase error:', error.message);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Failed to rephrase question' });
  }
});

// ─── Real-time nudge for AICopilot NudgeBar ───
router.post('/nudge', optionalAuth, async (req, res) => {
  const { currentQuestion, partialAnswer, stage, company, role: _role } = req.body || {};

  try {
    if (!groq || !partialAnswer || partialAnswer.length < 20) {
      return res.json({ nudge: null });
    }

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'system',
              content: `You are a real-time interview coach. Based on the candidate's partial answer to a ${stage} question at ${company}, give ONE brief coaching tip (max 15 words). Focus on what they should add or fix RIGHT NOW.
Respond as JSON: { "nudge": "your tip", "type": "structure|depth|confidence|filler|pace" }`,
            },
            {
              role: 'user',
              content: `Question: ${currentQuestion}\nPartial answer so far: ${partialAnswer.substring(0, 500)}`,
            },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.7,
          max_tokens: 300,
        }),
      timeoutMs: 30000,
      maxRetries: 2,
      baseDelayMs: 250,
    });

    const result = safeJsonParse(completion.choices?.[0]?.message?.content || '');
    if (!result) throw new Error('Failed to parse nudge response');
    res.json(result);
  } catch (error) {
    console.error('Nudge error:', error.message?.substring(0, 100));
    if (res.headersSent) return;
    res.json({ nudge: null });
  }
});

// ─── AI Copilot suggestions ───
router.post('/copilot-suggest', optionalAuth, async (req, res) => {
  const { company, role, stage, currentQuestion, partialAnswer, jobDescription } = req.body || {};

  try {
    if (!groq) {
      return res.json({
        starPrompts: { situation: 'Provide context', task: 'Describe your goal', action: 'Explain steps taken', result: 'Share impact' },
        keywords: ['leadership', 'metrics', 'scaling'],
        gapIndicators: ['Add more specific numbers'],
        strengthIndicators: ['Good problem definition'],
        structureSuggestion: 'Start with the problem, then your approach, then results.',
        followUpPredictions: ['Can you elaborate on the negative impacts?'],
      });
    }

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'system',
              content: `You are an expert AI interview copilot helping a candidate in a ${stage} interview at ${company} for ${role}.
The candidate is currently answering this question: "${currentQuestion}".
Their partial answer so far: "${partialAnswer || '(Not started yet)'}".
Job Description context: "${jobDescription || 'Standard software engineering role'}".

Analyze their answer in real-time and provide brief, punchy suggestions to guide them.

Respond strictly in this JSON format:
{
  "starPrompts": {
    "situation": "Brief prompt to establish context (e.g. 'Set the scene with X')",
    "task": "Brief prompt for the challenge",
    "action": "Brief prompt for their specific actions",
    "result": "Brief prompt to share metrics/outcomes"
  },
  "keywords": ["keyword1", "keyword2", "technology3"],
  "gapIndicators": ["Missing metric for X", "Clarify your specific role"],
  "strengthIndicators": ["Clear problem statement", "Good use of tech stack"],
  "structureSuggestion": "1 short sentence suggesting how to structure the rest of the answer.",
  "followUpPredictions": ["Potential follow-up 1", "Potential follow-up 2"]
}`,
            },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.6,
        }),
      timeoutMs: 12000,
      maxRetries: 2,
      baseDelayMs: 250,
    });

    const result = safeJsonParse(completion.choices?.[0]?.message?.content || '');
    if (!result) throw new Error('Failed to parse copilot response');
    res.json(result);
  } catch (error) {
    console.error('Copilot suggest error:', error.message);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Failed to generate copilot suggestions' });
  }
});

// ─── Interruption & Clarification Handling (Phase 3C) ───
router.post('/clarify', customInterviewLimiter, optionalAuth, async (req, res) => {
  const {
    clarificationQuestion,
    currentQuestion = '',
    context = '',
    company = 'Google',
    role = 'Software Engineer',
    stage = 'Technical',
  } = req.body || {};

  const query = String(clarificationQuestion || '').trim();
  if (!query) {
    return res.status(400).json({ error: 'clarificationQuestion is required' });
  }

  try {
    if (!groq) {
      return res.json({
        clarification: 'Good clarification. You can assume standard input bounds and focus on optimal asymptotic complexity.',
        restateQuestion: true,
        spokenClarification: 'Good question. You can assume standard inputs and focus on an optimal solution.',
      });
    }

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'system',
              content: `You are a real-time interviewer at ${company} conducting a ${stage} interview for ${role}.
The candidate just interrupted to ask a brief clarifying question:
Current Question: "${currentQuestion}"
Context: "${context}"

Instructions:
- Provide a direct, natural clarification in 1-2 sentences. Speak like a real senior engineer on a call.
- Answer scope, constraints, edge case assumptions, or format expectations clearly without solving the problem for them.
- Decide whether to restate the core question afterwards (true/false).
Respond in JSON:
{
  "clarification": "Clear and helpful 1-2 sentence clarification.",
  "restateQuestion": true,
  "spokenClarification": "Natural spoken response addressing their doubt directly."
}`,
            },
            {
              role: 'user',
              content: query,
            },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.6,
          max_tokens: 250,
        }),
      timeoutMs: 8000,
      maxRetries: 1,
      baseDelayMs: 200,
    });

    const parsed = safeJsonParse(completion.choices?.[0]?.message?.content || '');
    const clarification = parsed?.clarification || 'Good question. You can assume typical scale and standard constraints.';
    const restateQuestion = parsed?.restateQuestion !== false;
    const spokenClarification = parsed?.spokenClarification || clarification;

    return res.json({
      clarification,
      restateQuestion,
      spokenClarification,
    });
  } catch (error) {
    console.error('Clarify endpoint error:', error.message?.substring(0, 150));
    return res.json({
      clarification: 'Good clarification. For this problem, assume valid inputs and optimize for the common case.',
      restateQuestion: true,
      spokenClarification: 'Good question. Assume standard valid inputs and focus on optimal complexity.',
    });
  }
});

// ─── Live Code Review During Coding Questions (Phase 7A) ───
router.post('/code-review-live', customInterviewLimiter, optionalAuth, async (req, res) => {
  const {
    code = '',
    language = 'javascript',
    currentQuestion = '',
    company = 'Google',
    role = 'Software Engineer',
  } = req.body || {};

  const cleanCode = String(code || '').trim();
  if (!cleanCode || cleanCode.length < 20) {
    return res.json({ observation: '' });
  }

  try {
    if (!groq) {
      let heuristic = 'I see your initial setup — looks clean.';
      if (/Map|HashMap|dict|unordered_map/i.test(cleanCode)) {
        heuristic = 'I see you are using a hash map — good choice for O(1) lookups.';
      } else if (/Set|HashSet/i.test(cleanCode)) {
        heuristic = 'Using a set to track seen elements is a smart approach.';
      } else if (/while|for/i.test(cleanCode) && /left|right|pointer/i.test(cleanCode)) {
        heuristic = 'Two-pointer approach — good direction to keep space optimal.';
      }
      return res.json({ observation: heuristic });
    }

    const completion = await aiCallWithRetry({
      operation: () =>
        createGroqChatCompletion({
          model: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
          messages: [
            {
              role: 'system',
              content: `You are an expert technical interviewer at ${company} interviewing a candidate for ${role} and watching them write live code for: "${currentQuestion}".
Current language: ${language}.
Provide ONE brief, natural, insightful 1-line spoken observation or encouraging comment about their data structure choice, base case handling, or algorithmic direction.
RULES:
- Maximum 1 sentence (under 18 words).
- Casual, encouraging, senior engineering tone (e.g. "I see you're using a HashMap — good choice for O(1) lookup.", "Nice base-case check on empty input.")
- NO spoilers or full solutions.
Respond in JSON:
{
  "observation": "1-sentence spoken observation"
}`,
            },
            {
              role: 'user',
              content: cleanCode.substring(0, 1200),
            },
          ],
          response_format: { type: 'json_object' },
          temperature: 0.6,
          max_tokens: 150,
        }),
      timeoutMs: 8000,
      maxRetries: 1,
      baseDelayMs: 200,
    });

    const parsed = safeJsonParse(completion.choices?.[0]?.message?.content || '');
    const observation = String(parsed?.observation || '').trim();
    return res.json({ observation });
  } catch (err) {
    console.error('Code review live error:', err.message?.substring(0, 150));
    return res.json({ observation: '' });
  }
});

export default router;
