import Groq from 'groq-sdk';

/**
 * Safely initialize Groq client only if API key is available
 * Returns null if GROQ_API_KEY is not set (e.g., in test environments)
 */
let _cachedGroqClient = null;
let _cachedGroqKey = null;

export function getGroqClient() {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    _cachedGroqClient = null;
    _cachedGroqKey = null;
    return null;
  }
  if (_cachedGroqClient && _cachedGroqKey === apiKey) {
    return _cachedGroqClient;
  }
  _cachedGroqKey = apiKey;
  _cachedGroqClient = new Groq({ apiKey });
  return _cachedGroqClient;
}

/**
 * Check if Groq is configured
 */
export function isGroqConfigured() {
  return !!process.env.GROQ_API_KEY;
}
