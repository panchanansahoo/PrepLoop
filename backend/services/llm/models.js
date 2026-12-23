import { OPENROUTER_MODELS } from '../openRouterService.js';

export const ROUTER_MODELS = {
  GROQ_20B: process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-20b',
  GROQ_120B: process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
  GEMINI_FLASH: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  OPENROUTER_8B: OPENROUTER_MODELS.LLAMA_8B_FREE,
  OPENROUTER_70B: OPENROUTER_MODELS.LLAMA_70B_FREE,
};

export function bindGroqModels(fastModel, deepModel) {
  if (fastModel) {
    ROUTER_MODELS.GROQ_20B = fastModel;
    process.env.GROQ_FAST_MODEL = fastModel;
  }
  if (deepModel) {
    ROUTER_MODELS.GROQ_120B = deepModel;
    process.env.GROQ_MODEL = deepModel;
  }
}
