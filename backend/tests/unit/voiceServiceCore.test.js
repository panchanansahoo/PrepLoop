import { describe, it, expect } from 'vitest';
import {
  cleanTextForSpeech,
  getAvailableProviders,
  getTtsCacheStats,
  getTtsProviderOrder,
  streamTextToSpeech,
  trimWavSilence,
  WHISPER_DOMAIN_VOCABULARY_PROMPT,
} from '../../services/voiceService.js';

function makePcm16Wav(samples, sampleRate = 1000) {
  const dataSize = samples.length * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  samples.forEach((v, i) => buf.writeInt16LE(v, 44 + i * 2));
  return buf;
}

describe('voiceService core utilities', () => {
  it('exposes provider availability, cache stats, and Whisper vocabulary prompt', () => {
    const providers = getAvailableProviders();
    expect(providers).toHaveProperty('tts');
    expect(providers).toHaveProperty('stt');
    expect(providers.tts.edge).toBe(true);

    const stats = getTtsCacheStats();
    expect(typeof stats.itemCount).toBe('number');
    expect(stats.itemCount).toBeGreaterThanOrEqual(0);
    expect(stats.maxBytes).toBeGreaterThan(0);
    expect(stats.maxItems).toBeGreaterThan(0);

    expect(WHISPER_DOMAIN_VOCABULARY_PROMPT).toMatch(/Kubernetes|PostgreSQL|Redis/);
  });

  it('trimWavSilence leaves non-WAV, short, and already-trimmed buffers untouched', () => {
    const shortBuf = Buffer.from('tiny');
    expect(trimWavSilence(shortBuf)).toBe(shortBuf);

    const notWav = Buffer.alloc(100, 1);
    expect(trimWavSilence(notWav)).toBe(notWav);

    const loud = makePcm16Wav(new Array(20).fill(5000), 1000);
    expect(trimWavSilence(loud, 350, 0)).toBe(loud);
  });

  it('trimWavSilence trims leading and trailing silence while keeping safety margin', () => {
    const samples = [
      ...new Array(40).fill(0),
      ...new Array(20).fill(4000),
      ...new Array(40).fill(0),
    ];
    const wav = makePcm16Wav(samples, 1000);
    const trimmed = trimWavSilence(wav, 350, 5); // 5ms @ 1kHz = 5 samples margin each side
    expect(trimmed.length).toBeLessThan(wav.length);
    // Expected: 5 + 20 + 5 = 30 samples -> 60 bytes data + 44 byte header = 104 bytes
    expect(trimmed.length).toBe(44 + 30 * 2);
    expect(trimmed.toString('ascii', 0, 4)).toBe('RIFF');
    expect(trimmed.readUInt32LE(40)).toBe(30 * 2);
  });

  it('cleanTextForSpeech strips markdown/URLs and handles empty input', () => {
    expect(cleanTextForSpeech('')).toBe('');
    const out = cleanTextForSpeech('Check **strict** `a !== b` and `c === d` at https://example.com');
    expect(out).not.toContain('**');
    expect(out).not.toContain('https://');
    expect(out).toMatch(/not equal|not strictly equal/i);
    expect(out).toMatch(/equal/i);
  });

  it('streamTextToSpeech validates required arguments', async () => {
    await expect(streamTextToSpeech('', 'friendly', 'female', () => {})).rejects.toThrow(/Text is required/i);
    await expect(streamTextToSpeech('Hello', 'friendly', 'female', null)).rejects.toThrow(/onChunk/i);
  });

  it('getTtsProviderOrder supports unified voice configuration and filters invalid entries', () => {
    expect(getTtsProviderOrder('')).toEqual(['elevenlabs', 'openai', 'edge', 'groq', 'kokoro']);
    expect(getTtsProviderOrder('kokoro, edge, groq-orpheus, invalid, kokoro')).toEqual(['kokoro', 'edge', 'groq']);
    expect(getTtsProviderOrder('bogus')).toEqual(['elevenlabs', 'openai', 'edge', 'groq', 'kokoro']);
  });
});
