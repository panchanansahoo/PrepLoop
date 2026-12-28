import express from 'express';
import { authenticateToken } from '../middleware/auth.ts';
import { aiCallWithRetry } from '../utils/aiClient.js';
import { sanitizeDocumentForPrompt, fenceUntrustedContent } from '../utils/promptInjectionGuard.js';
import { getGroqClient } from '../utils/groqClient.js';
import { quotaGuard, DEGRADATION_MODES } from '../services/quotaGuard.js';
import { stripReasoningTokens } from '../services/openRouterService.js';

const router = express.Router();

function formatComponents(components) {
  if (Array.isArray(components)) {
    const valid = components.filter(c => typeof c === 'string' && c.trim()).map(c => c.trim()).slice(0, 50);
    return valid.length > 0 ? valid.join(', ') : 'None specified';
  }
  if (typeof components === 'string' && components.trim()) {
    return components.trim().slice(0, 500);
  }
  return 'None specified';
}

const systemDesignTopics = [
  {
    id: 1,
    title: 'Design Twitter',
    difficulty: 'Hard',
    description: 'Design a simplified version of Twitter with features like posting tweets, following users, and viewing timeline.',
    keyComponents: ['Load Balancer', 'Application Servers', 'Database', 'Cache', 'CDN', 'Message Queue'],
    estimations: 'Assume 500M users, 200M DAU, 100M tweets per day'
  },
  {
    id: 2,
    title: 'Design URL Shortener',
    difficulty: 'Medium',
    description: 'Design a URL shortening service like bit.ly that converts long URLs to short URLs and redirects users.',
    keyComponents: ['Load Balancer', 'API Gateway', 'Database', 'Cache'],
    estimations: 'Assume 100M URLs shortened per month, 1B redirects per month'
  },
  {
    id: 3,
    title: 'Design Netflix',
    difficulty: 'Hard',
    description: 'Design a video streaming platform with features like video upload, encoding, streaming, and recommendations.',
    keyComponents: ['CDN', 'Video Storage', 'Encoding Service', 'Recommendation Engine', 'User Database'],
    estimations: 'Assume 200M users, 10M concurrent streams'
  },
  {
    id: 4,
    title: 'Design Uber',
    difficulty: 'Hard',
    description: 'Design a ride-sharing platform with real-time location tracking, matching riders with drivers.',
    keyComponents: ['Location Service', 'Matching Service', 'Payment Gateway', 'Real-time Database'],
    estimations: 'Assume 10M daily active riders, 1M daily active drivers'
  }
];

router.get('/topics', (req, res) => {
  res.json({ topics: systemDesignTopics });
});

router.get('/topics/:id', (req, res) => {
  const { id } = req.params;
  if (!/^\d+$/.test(String(id))) {
    return res.status(400).json({ error: 'Invalid topic ID' });
  }
  const topic = systemDesignTopics.find(t => t.id === parseInt(id, 10));
  
  if (!topic) {
    return res.status(404).json({ error: 'Topic not found' });
  }
  
  res.json({ topic });
});

router.post('/feedback', authenticateToken, async (req, res) => {
  const { topicId, design, components, problemTitle, requirements, systemDescription } = req.body || {};
  const componentsText = formatComponents(components);

  try {
    const parsedTopicId = /^\d+$/.test(String(topicId || '')) ? parseInt(topicId, 10) : null;
    const topic = parsedTopicId !== null
      ? systemDesignTopics.find(t => t.id === parsedTopicId)
      : null;

    const title = sanitizeDocumentForPrompt(problemTitle || topic?.title || (topicId ? `Topic ${topicId}` : 'System Design Problem'), 200);
    const description = sanitizeDocumentForPrompt(systemDescription || topic?.description || 'N/A', 1500);

    let requirementsText = '';
    if (requirements) {
      if (typeof requirements === 'string') {
        requirementsText = requirements;
      } else if (Array.isArray(requirements)) {
        requirementsText = requirements.join(', ');
      } else if (typeof requirements === 'object') {
        const parts = [];
        if (Array.isArray(requirements.functional) && requirements.functional.length > 0) {
          parts.push(`Functional:\n- ${requirements.functional.join('\n- ')}`);
        }
        if (Array.isArray(requirements.nonFunctional) && requirements.nonFunctional.length > 0) {
          parts.push(`Non-Functional:\n- ${requirements.nonFunctional.join('\n- ')}`);
        }
        requirementsText = parts.length > 0 ? parts.join('\n') : JSON.stringify(requirements);
      }
    }

    if (!topic && !problemTitle && !design) {
      return res.status(400).json({ error: 'Problem details or design required' });
    }

    if (!groq) {
      return res.json({
        feedback: {
          strengths: [
            'Good choice of components',
            'Considered scalability'
          ],
          improvements: [
            'Consider adding caching layer',
            'Think about database replication'
          ],
          score: 80,
          detailedFeedback: `Overall solid design for ${title}. Consider adding more details about how components communicate.`
        }
      });
    }

    const groq = getGroqClient();
    const deepModel = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
    const fastModel = process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b';
    const model = quotaGuard.getCurrentMode({ isNewSession: false }) === DEGRADATION_MODES.NORMAL && quotaGuard.canUseModel(deepModel, 1200).allowed ? deepModel : fastModel;
    if (!groq || !quotaGuard.canUseModel(model, 1000).allowed) {
      return res.json({ feedback: { strengths: ['Design submitted'], improvements: ['Consider adding caching and replication'], score: 75, detailedFeedback: 'AI analysis temporarily unavailable.' } });
    }
    const completion = await aiCallWithRetry({
      operation: () => groq.chat.completions.create({
        model,
        ...(model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        messages: [
          {
            role: 'system',
            content: `You are a senior system design architect. Evaluate system design solutions and provide constructive feedback.
            Consider: scalability, reliability, maintainability, performance, cost-effectiveness.
            Format response as JSON with: strengths (array), improvements (array), score (0-100), detailedFeedback (string)`
          },
          {
            role: 'user',
            content: `Topic: ${title}\nDescription: ${description}${requirementsText ? `\nRequirements:\n${sanitizeDocumentForPrompt(requirementsText, 2000)}` : ''}\n\nUser's Design:\n${fenceUntrustedContent(design || 'Not specified', 'candidate_design', 6000)}\n\nComponents used: ${sanitizeDocumentForPrompt(componentsText, 1000)}\n\nProvide feedback.`
          }
        ],
        response_format: { type: 'json_object' },
        max_tokens: 1200,
      }),
      timeoutMs: 12000,
      maxRetries: 1,
      baseDelayMs: 250
    });
    quotaGuard.recordUsage({
      provider: 'groq',
      model,
      promptTokens: completion.usage?.prompt_tokens || 0,
      completionTokens: completion.usage?.completion_tokens || 0,
      totalTokens: completion.usage?.total_tokens || null,
      userId: req.user?.id || null,
      countTurn: false,
    });

    let feedback;
    try {
      const raw = stripReasoningTokens(completion.choices?.[0]?.message?.content || '');
      feedback = JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, ''));
    } catch {
      feedback = { strengths: ['Design submitted'], improvements: ['Try again for detailed analysis'], score: 70, detailedFeedback: 'AI analysis temporarily unavailable.' };
    }
    res.json({ feedback });
  } catch (error) {
    console.error('System design feedback error:', error);
    res.status(500).json({ error: 'Failed to generate feedback' });
  }
});

router.post('/diagram-explain', authenticateToken, async (req, res) => {
  const { diagram, components } = req.body || {};
  const componentsText = formatComponents(components);

  if (!diagram && (!components || (Array.isArray(components) && components.length === 0))) {
    return res.status(400).json({ error: 'Diagram or components required' });
  }

  try {
    const groq = getGroqClient();
    const fastModel = process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b';
    if (!groq || !quotaGuard.canUseModel(fastModel, 800).allowed) {
      return res.json({
        explanation: 'Your system design includes key components for scalability and reliability. Consider adding monitoring and logging systems.'
      });
    }

    const completion = await aiCallWithRetry({
      operation: () => groq.chat.completions.create({
        model: fastModel,
        ...(fastModel.includes('gpt-oss') ? { reasoning_effort: 'low' } : {}),
        messages: [
          {
            role: 'system',
            content: 'You are a system design expert. Explain system architecture diagrams clearly, highlighting data flow and component interactions.'
          },
          {
            role: 'user',
            content: `Explain this system design:\nComponents: ${sanitizeDocumentForPrompt(componentsText, 1000)}\nDiagram description:\n${fenceUntrustedContent(diagram || '', 'candidate_diagram', 6000)}`
          }
        ],
        max_tokens: 800,
      }),
      timeoutMs: 12000,
      maxRetries: 1,
      baseDelayMs: 250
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

    res.json({
      explanation: stripReasoningTokens(completion.choices?.[0]?.message?.content || '') || 'Unable to generate diagram explanation.'
    });
  } catch (error) {
    console.error('Diagram explanation error:', error);
    res.status(500).json({ error: 'Failed to explain diagram' });
  }
});

export default router;
