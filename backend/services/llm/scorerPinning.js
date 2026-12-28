import { createLogger } from '../../utils/structuredLogger.js';
import { quotaGuard } from '../quotaGuard.js';
import { supabaseAdmin } from '../../db/supabaseClient.js';
import { ROUTER_MODELS } from './models.js';

const logger = createLogger('llm-scorer-pinning');

const MAX_SESSION_SCORERS = 2000;

// Session-pinned scorers: Map<sessionId, { provider: 'groq'|'gemini'|'openrouter', model: string, pinnedAt: number }>
export const sessionScorers = new Map();

function storeSessionScorer(sessionId, entry) {
  if (sessionScorers.size >= MAX_SESSION_SCORERS && !sessionScorers.has(sessionId)) {
    const oldestKey = sessionScorers.keys().next().value;
    if (oldestKey !== undefined) sessionScorers.delete(oldestKey);
  }
  sessionScorers.set(sessionId, entry);
}

export function getSessionScorer(sessionId) {
  if (!sessionId) return null;
  return sessionScorers.get(sessionId) || null;
}

/**
 * Persists pinned scorer to in-memory map AND Supabase (session_pinned_scorers table & interview_sessions row)
 * so cold process restarts never reset the assigned scoring model.
 */
export function setSessionScorer(sessionId, provider, model) {
  if (!sessionId) return;
  const entry = { provider, model, pinnedAt: Date.now() };
  storeSessionScorer(sessionId, entry);

  if (supabaseAdmin) {
    Promise.allSettled([
      supabaseAdmin
        .from('session_pinned_scorers')
        .upsert(
          {
            session_id: sessionId,
            provider,
            model,
            pinned_at: new Date(entry.pinnedAt).toISOString(),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'session_id' }
        ),
      supabaseAdmin
        .from('interview_sessions')
        .update({
          pinned_scorer: entry,
          ai_model_version: `${provider}:${model}`,
          updated_at: new Date().toISOString(),
        })
        .eq('session_id', sessionId),
    ]).catch((err) => {
      logger.warn('[LLM Router] Supabase session scorer persist skipped:', err.message);
    });
  }
}

/**
 * Loads session-pinned scorer from Supabase on cold start / restart.
 */
export async function loadSessionScorer(sessionId) {
  if (!sessionId) return null;
  if (sessionScorers.has(sessionId)) return sessionScorers.get(sessionId);
  if (!supabaseAdmin) return null;

  try {
    const [standaloneRes, sessRes] = await Promise.allSettled([
      supabaseAdmin
        .from('session_pinned_scorers')
        .select('provider, model, pinned_at')
        .eq('session_id', sessionId)
        .maybeSingle(),
      supabaseAdmin
        .from('interview_sessions')
        .select('pinned_scorer, ai_model_version')
        .eq('session_id', sessionId)
        .maybeSingle(),
    ]);

    const standalone = standaloneRes.status === 'fulfilled' ? standaloneRes.value?.data : null;
    if (standalone?.provider && standalone?.model) {
      const entry = {
        provider: standalone.provider,
        model: standalone.model,
        pinnedAt: standalone.pinned_at ? new Date(standalone.pinned_at).getTime() : Date.now(),
      };
      storeSessionScorer(sessionId, entry);
      return entry;
    }

    const sessRow = sessRes.status === 'fulfilled' ? sessRes.value?.data : null;

    if (sessRow?.pinned_scorer?.provider && sessRow?.pinned_scorer?.model) {
      const entry = {
        provider: sessRow.pinned_scorer.provider,
        model: sessRow.pinned_scorer.model,
        pinnedAt: sessRow.pinned_scorer.pinnedAt || Date.now(),
      };
      storeSessionScorer(sessionId, entry);
      return entry;
    }

    if (sessRow?.ai_model_version && sessRow.ai_model_version.includes(':')) {
      const [prov, mod] = sessRow.ai_model_version.split(':');
      const entry = { provider: prov, model: mod, pinnedAt: Date.now() };
      storeSessionScorer(sessionId, entry);
      return entry;
    }
  } catch (err) {
    logger.warn('[LLM Router] Failed to load session scorer from Supabase:', err.message);
  }
  return null;
}

/**
 * Load spreading: distributes new candidate sessions between Groq 20b and Google AI Studio (Gemini).
 * Prevents Groq 20b RPM exhaustion by sharing candidate load across healthy free providers.
 */
export function selectInitialScorer(sessionId) {
  if (sessionId && sessionId.includes('gemini')) return 'gemini';
  if (sessionId && sessionId.includes('groq')) return 'groq';

  const groqOk = quotaGuard.canUseModel(ROUTER_MODELS.GROQ_20B, 400).allowed;
  const geminiOk = Boolean(process.env.GEMINI_API_KEY) && quotaGuard.canUseModel(ROUTER_MODELS.GEMINI_FLASH, 400).allowed;

  if (!groqOk && geminiOk) return 'gemini';
  if (!groqOk && !geminiOk) return 'openrouter';

  const rawGeminiRatio = process.env.GEMINI_SCORING_RATIO;
  const geminiRatio = (rawGeminiRatio !== undefined && rawGeminiRatio !== '' && Number.isFinite(Number(rawGeminiRatio)))
    ? Number(rawGeminiRatio)
    : (process.env.LOAD_SPREAD_GEMINI === 'true' ? 0.3 : 0.25);
  if (geminiRatio > 0 && geminiOk && sessionId) {
    let hash = 0;
    for (let i = 0; i < sessionId.length; i++) {
      hash = ((hash << 5) - hash + sessionId.charCodeAt(i)) | 0;
    }
    const bucket = (Math.abs(hash) % 100) / 100;
    if (bucket < geminiRatio) {
      return 'gemini';
    }
  }

  return 'groq';
}

export function clearSessionScorer(sessionId) {
  if (!sessionId) return;
  sessionScorers.delete(sessionId);
}
