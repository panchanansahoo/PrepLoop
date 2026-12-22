import { describe, it, expect } from 'vitest';
import {
  cleanTextForSpeech,
  getAvailableProviders,
  getTtsCacheStats,
  trimWavSilence,
  WHISPER_DOMAIN_VOCABULARY_PROMPT,
} from '../../services/voiceService.js';
import {
  CodeReviewService,
  InterviewSimulatorService,
} from '../../services/aiService.js';

function buildTestWav(samples, sampleRate = 16000) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20);  // PCM format
  buf.writeUInt16LE(1, 22);  // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34); // 16-bit
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    buf.writeInt16LE(samples[i], 44 + i * 2);
  }
  return buf;
}

describe('voiceService pure helpers', () => {
  it('cleans markdown, code blocks, URLs, emojis, and Big-O notation for TTS', () => {
    expect(cleanTextForSpeech('')).toBe('');
    expect(cleanTextForSpeech(null)).toBe('');

    const raw = '# Title\nCheck **complexity**: `O(n^2)` vs O(log n) && see [docs](https://example.com) ```js\nconst a = 1;\n``` 🚀';
    const cleaned = cleanTextForSpeech(raw);
    expect(cleaned).not.toContain('```');
    expect(cleaned).not.toContain('**');
    expect(cleaned).not.toContain('https://example.com');
    expect(cleaned).not.toContain('🚀');
    expect(cleaned.toLowerCase()).toContain('o of n squared');
    expect(cleaned.toLowerCase()).toContain('o of log n');
    expect(cleaned).toContain('here is the code.');
    expect(cleaned).toContain('docs');
  });

  it('expands operators and strips list markers', () => {
    const cleaned = cleanTextForSpeech('- item one\n1. item two\na === b || c !== d => e <= f >= g');
    expect(cleaned).toContain('equals');
    expect(cleaned).toContain('or');
    expect(cleaned).toContain('does not equal');
    expect(cleaned).toContain('yields');
    expect(cleaned).toContain('is less than or equal to');
    expect(cleaned).toContain('is greater than or equal to');
    expect(cleaned).not.toMatch(/^\s*[-*+]/);
  });

  it('returns provider availability and cache stats shapes', () => {
    const providers = getAvailableProviders();
    expect(providers).toBeTruthy();
    expect(typeof providers).toBe('object');

    const stats = getTtsCacheStats();
    expect(stats).toBeTruthy();
    expect(typeof stats).toBe('object');
    expect(WHISPER_DOMAIN_VOCABULARY_PROMPT).toContain('Kubernetes');
  });

  it('trims leading and trailing silence from 16-bit PCM WAV while leaving non-WAV untouched', () => {
    const nonWav = Buffer.from('not a wav file at all - just bytes');
    expect(trimWavSilence(nonWav)).toBe(nonWav);
    expect(trimWavSilence(Buffer.alloc(10)).length).toBe(10);

    const silentLead = new Array(800).fill(0);
    const tone = new Array(400).fill(4000);
    const silentTail = new Array(800).fill(0);
    const wav = buildTestWav([...silentLead, ...tone, ...silentTail], 16000);

    const trimmed = trimWavSilence(wav, 350, 5);
    expect(trimmed.toString('ascii', 0, 4)).toBe('RIFF');
    expect(trimmed.toString('ascii', 8, 12)).toBe('WAVE');
    expect(trimmed.length).toBeLessThan(wav.length);
    expect(trimmed.length).toBeGreaterThan(44);
  });
});

describe('aiService CodeReviewService & InterviewSimulatorService helpers', () => {
  it('parses valid fenced/noisy JSON review responses and clamps scores to 0..100', () => {
    const raw = 'Sure! Here is the review:\n{"timeComplexity":"O(n)","spaceComplexity":"O(1)","communicationScore":150,"correctnessScore":-10,"efficiencyScore":88,"overallScore":92,"optimizationSuggestions":["Use two pointers"]}\nHope that helps!';
    const parsed = CodeReviewService._parseReviewResponse(raw);
    expect(parsed.timeComplexity).toBe('O(n)');
    expect(parsed.spaceComplexity).toBe('O(1)');
    expect(parsed.communicationScore).toBe(100);
    // Note: -10 is truthy, clamped to 0
    expect(parsed.correctnessScore).toBe(0);
    expect(parsed.efficiencyScore).toBe(88);
    expect(parsed.overallScore).toBe(92);
    expect(parsed.optimizationSuggestions).toEqual(['Use two pointers']);
  });

  it('returns safe default review object when JSON parsing fails', () => {
    const fallback = CodeReviewService._parseReviewResponse('No JSON here at all');
    expect(fallback.timeComplexity).toBe('Error parsing');
    expect(fallback.overallScore).toBe(50);
    expect(fallback.edgeCasesCovered).toEqual({ found: [], missed: [] });
  });

  it('normalizes interview modes and compresses long realtime voice prompts', () => {
    expect(InterviewSimulatorService._normalizeInterviewMode('full_realtime')).toBe('full_realtime');

    expect(InterviewSimulatorService._compressForRealtimeVoice('', 'full_realtime')).toContain('complexity');
    const longMsg = 'Good start on the architecture. ' + 'You should consider horizontal sharding and read replicas carefully for high throughput workloads. '.repeat(4);
    const compressed = InterviewSimulatorService._compressForRealtimeVoice(longMsg, 'full_realtime');
    expect(compressed.split(' ').length).toBeLessThanOrEqual(36);

    const otherMode = InterviewSimulatorService._compressForRealtimeVoice(longMsg, 'text');
    expect(otherMode).toBe(longMsg);
  });

  it('builds stage plans and extracts technical signals from candidate responses', () => {
    const plan = InterviewSimulatorService._buildStagePlan('dsa');
    expect(Array.isArray(plan)).toBe(true);
    expect(plan.length).toBeGreaterThan(0);

    const initialState = InterviewSimulatorService._buildInitialInterviewState('system_design', 'hard', 'Google', 6);
    expect(initialState).toBeTruthy();

    const signals = InterviewSimulatorService._extractResponseSignals(
      'I would use a hash map for O(1) lookup, handle null input edge cases, and trade off memory for O(n) time.',
      'dsa'
    );
    expect(signals).toBeTruthy();
    expect(typeof signals).toBe('object');
  });
});
