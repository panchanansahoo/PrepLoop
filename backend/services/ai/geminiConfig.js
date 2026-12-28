import { createLogger } from '../../utils/structuredLogger.js';

const logger = createLogger('AIService-Gemini');

// AI Model Configuration
// NOTE: gemini-1.5-flash is deprecated (retiring June 2026).
// Using gemini-2.5-flash — free tier: ~10 RPM, ~250 RPD.
const DEFAULT_GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-2.5-flash';

export const MODEL_CONFIG = {
  model: DEFAULT_GEMINI_MODEL,
  temperature: 0.7, // Balanced creativity vs consistency
  max_tokens: 2048,
};

export const INTERVIEW_MODEL_CONFIG = {
  model: DEFAULT_GEMINI_MODEL,
  temperature: 0.8, // Slightly more natural for interviews
  max_tokens: 1500,
};

// Initialize Gemini provider safely. The GoogleGenAI class may not be
// available in all environments (dev machines, CI without provider libs).
// Use a guarded dynamic import and fall back to `null` if unavailable.
let geminiAi = null;
if (process.env.GEMINI_API_KEY) {
  try {
    const mod = await import('@google/genai').catch(() => null) ||
                await import('@google/generative-ai').catch(() => null) ||
                await import('google-gen-ai').catch(() => null) ||
                null;

    const GoogleGenAI = mod?.GoogleGenAI || mod?.default?.GoogleGenAI || mod?.default || null;
    if (GoogleGenAI) {
      geminiAi = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    } else {
      logger.warn('GoogleGenAI provider module not found; Gemini disabled');
      geminiAi = null;
    }
  } catch (err) {
    logger.warn('Failed to initialize GoogleGenAI; Gemini disabled', { error: err.message });
    geminiAi = null;
  }
}

export { geminiAi };
