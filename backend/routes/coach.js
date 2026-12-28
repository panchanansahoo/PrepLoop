import express from 'express';
import { authenticateToken } from '../middleware/auth.ts';
import { aiCallWithRetry } from '../utils/aiClient.js';
import { getGroqClient } from '../utils/groqClient.js';
import { quotaGuard } from '../services/quotaGuard.js';
import { stripReasoningTokens } from '../services/openRouterService.js';

const router = express.Router();

const getSystemPrompt = (mode) => {
  const basePrompt = "You are an expert AI Technical Coach on PrepLoop. Your goal is to help users master software engineering concepts through the Socratic method. Do not just give answers; ask guiding questions to help the user derive the solution. Be concise, encouraging, and technically precise.";
  
  const prompts = {
    general: `${basePrompt} You can assist with DSA, System Design, and Career advice.`,
    dsa: `${basePrompt} Focus on Data Structures and Algorithms. When asked about a problem, ask about time/space complexity, edge cases, and potential approaches before providing code. Use pseudocode to explain logic first.`,
    system_design: `${basePrompt} Focus on System Design. Guide the user through requirements gathering, capacity estimation, API design, and database schema design. Use standard terminology (Load Balancer, Sharding, CAP theorem).`,
    career: `${basePrompt} Focus on Career advice. Help with resume tips, negotiation strategies, and behavioral interview prep (STAR method).`
  };
  return prompts[mode] || prompts.general;
};

const getMockResponse = (message, _mode) => {
  const lowerMessage = String(message || '').toLowerCase();
  
  if (lowerMessage.includes('dynamic programming') || lowerMessage.includes('dp')) {
    return {
      response: `Dynamic Programming is a powerful technique for optimization. To help you understand it better, let me ask:
      
1. Can you identify overlapping subproblems in this scenario?
2. Does the problem have an optimal substructure?

Thinking about the Fibonacci sequence is a great start. How would you optimize a naive recursive Fibonacci function?`,
      suggestions: ["Memoization vs Tabulation", "Explain Fibonacci DP", "Knapsack Problem"],
      resources: [{ title: "DP Patterns", url: "/dsa-patterns" }]
    };
  }
  
  // ... (Keep existing mock logic or expand)
  
  return {
    response: "I'm your AI Coach. I can help you with DSA, System Design, or Career advice. What concept are you struggling with right now?",
    suggestions: ["Explain recursion", "System Design basics", "Mock Interview tips"]
  };
};

router.post('/chat', authenticateToken, async (req, res) => {
  try {
    const { message, mode, history } = req.body || {};
    if (typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'message string is required' });
    }
    const safeHistory = Array.isArray(history)
      ? history
          .filter(h => h && ['user', 'assistant'].includes(h.role) && typeof h.content === 'string')
          .slice(-10)
      : [];

    // Context management
    const messages = [
      { role: 'system', content: getSystemPrompt(mode) },
      ...safeHistory.map(h => ({ role: h.role, content: h.content })),
      { role: 'user', content: message }
    ];

    const groq = getGroqClient();
    const fastModel = process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b';
    if (groq && quotaGuard.canUseModel(fastModel, 800).allowed) {
      const completion = await aiCallWithRetry({
        operation: () => groq.chat.completions.create({
          model: fastModel,
          ...(fastModel.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
          messages,
          temperature: 0.6,
          max_tokens: 1024
        }),
        timeoutMs: 12000,
        maxRetries: 1,
        baseDelayMs: 250,
      });
      quotaGuard.recordUsage({
        provider: 'groq',
        model: fastModel,
        promptTokens: completion.usage?.prompt_tokens || 0,
        completionTokens: completion.usage?.completion_tokens || 0,
        totalTokens: completion.usage?.total_tokens || null,
        userId: req.user?.id || null,
        countTurn: false,
      });
      const responseContent = stripReasoningTokens(completion.choices[0]?.message?.content || '');
      
      // Simple heuristic for suggestions (in production, we'd ask the AI to generate these as structured JSON)
      res.json({
        response: responseContent,
        suggestions: ["Give me an example", "Explain with code", "Test my understanding"], 
        resources: []
      });
    } else {
       // Fallback to mock
       const mock = getMockResponse(message, mode);
       res.json(mock);
    }
  } catch (error) {
    console.error('Error in coach chat:', error.message || error);
    const mock = getMockResponse(req.body?.message || '', req.body?.mode);
    res.json({
      ...mock,
      degraded: true,
    });
  }
});

/**
 * POST /api/ai/coach/socratic-challenge
 * Generates a concept-level Socratic interview thought experiment
 */
router.post('/socratic-challenge', authenticateToken, async (req, res) => {
  try {
    const { topic = 'dsa', concept = 'Hash Maps vs BST' } = req.body;

    const groq = getGroqClient();
    const fastModel = process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b';
    if (groq && quotaGuard.canUseModel(fastModel, 350).allowed) {
      const completion = await aiCallWithRetry({
        operation: () => groq.chat.completions.create({
          model: fastModel,
          ...(fastModel.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
          messages: [
            {
              role: 'system',
              content: 'You are the PrepLoop Socratic Coach. Pose a targeted 2-part interview thought experiment to test understanding without giving away the answer. Be punchy and educational.',
            },
            {
              role: 'user',
              content: `Give me a Socratic challenge on topic "${topic}", specifically testing the concept "${concept}".`,
            },
          ],
          temperature: 0.7,
          max_tokens: 300,
        }),
        timeoutMs: 10000,
        maxRetries: 1,
      });
      quotaGuard.recordUsage({
        provider: 'groq',
        model: fastModel,
        promptTokens: completion.usage?.prompt_tokens || 0,
        completionTokens: completion.usage?.completion_tokens || 0,
        totalTokens: completion.usage?.total_tokens || null,
        userId: req.user?.id || null,
        countTurn: false,
      });

      return res.json({
        success: true,
        topic,
        concept,
        challenge: stripReasoningTokens(completion.choices[0]?.message?.content || ''),
      });
    }

    // Fallback response
    return res.json({
      success: true,
      topic,
      concept,
      challenge: `Consider this scenario: You need to design an in-memory cache supporting O(1) lookups and order traversal by insertion time. Would a Hash Table alone suffice? What data structure combination would you propose, and what are the trade-offs?`,
    });
  } catch (err) {
    console.error('Error generating Socratic challenge:', err);
    return res.status(500).json({ error: 'Failed to generate Socratic challenge' });
  }
});

export default router;
