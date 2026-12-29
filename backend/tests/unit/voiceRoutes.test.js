import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockVoiceService } = vi.hoisted(() => ({
  mockVoiceService: {
    textToSpeech: vi.fn(),
    streamTextToSpeech: vi.fn(),
    speechToText: vi.fn(),
    getAvailableProviders: vi.fn(() => ({ tts: { edge: true }, stt: { groq: true } })),
    getProviderStats: vi.fn(() => ({})),
  },
}));

vi.mock('../../services/voiceService.js', () => ({
  default: mockVoiceService,
  groqClient: null,
}));

vi.mock('../../middleware/apiRateLimiter.js', () => ({
  voiceTtsLimiter: (_req, _res, next) => next(),
  voiceSttLimiter: (_req, _res, next) => next(),
}));

vi.mock('../../middleware/usageQuota.ts', () => ({
  usageQuota: () => (_req, _res, next) => next(),
}));

vi.mock('../../middleware/auth.ts', () => ({
  optionalAuth: (_req, _res, next) => next(),
  authenticateToken: (_req, _res, next) => next(),
}));

import voiceRouter from '../../routes/voice.js';

function invokeVoiceRoute(path, method, body = {}) {
  return new Promise((resolve, reject) => {
    const layer = voiceRouter.stack.find(
      (l) => l.route && l.route.path === path && l.route.methods[method.toLowerCase()],
    );
    if (!layer) return reject(new Error(`Route ${method} ${path} not found`));

    const headers = {};
    const writtenChunks = [];
    const req = {
      method: method.toUpperCase(),
      path,
      url: path,
      body,
      query: {},
      params: {},
      headers: {},
      ip: '127.0.0.1',
      on: () => {},
    };
    const res = {
      statusCode: 200,
      headersSent: false,
      writableEnded: false,
      _closeHandlers: [],
      on(evt, fn) {
        if (evt === 'close') this._closeHandlers.push(fn);
      },
      set(obj) {
        Object.entries(obj).forEach(([k, v]) => { headers[k.toLowerCase()] = String(v); });
        return this;
      },
      setHeader(k, v) {
        headers[k.toLowerCase()] = String(v);
        return this;
      },
      type(ct) {
        headers['content-type'] = ct;
        return this;
      },
      flushHeaders() {
        this.headersSent = true;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      write(chunk) {
        this.headersSent = true;
        writtenChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return true;
      },
      end() {
        this.writableEnded = true;
        this._closeHandlers.forEach((fn) => fn());
        resolve({ status: this.statusCode, headers, body: Buffer.concat(writtenChunks) });
        return this;
      },
      send(payload) {
        this.headersSent = true;
        this.writableEnded = true;
        resolve({ status: this.statusCode, headers, body: payload });
        return this;
      },
      json(payload) {
        this.headersSent = true;
        this.writableEnded = true;
        resolve({ status: this.statusCode, headers, json: payload });
        return this;
      },
    };

    const handlers = layer.route.stack.map((s) => s.handle);
    let idx = 0;
    const next = (err) => {
      if (err) return reject(err);
      const fn = handlers[idx++];
      if (!fn) return;
      Promise.resolve(fn(req, res, next)).catch(reject);
    };
    next();
  });
}

describe('voice routes (offline unit tests)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not mount removed legacy routes (/tts-fast, /backchannel-clips)', () => {
    const paths = voiceRouter.stack.filter((l) => l.route).map((l) => l.route.path);
    expect(paths).not.toContain('/tts-fast');
    expect(paths).not.toContain('/backchannel-clips');
    expect(paths).toContain('/tts');
    expect(paths).toContain('/tts-stream');
  });

  it('POST /pre-warm returns keep-alive warm response', async () => {
    const res = await invokeVoiceRoute('/pre-warm', 'POST');
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ ok: true, warm: true });
    expect(res.headers.connection).toBe('keep-alive');
  });

  it('POST /tts-stream rejects empty or oversized text with 400', async () => {
    const empty = await invokeVoiceRoute('/tts-stream', 'POST', { text: '   ' });
    expect(empty.status).toBe(400);

    const tooLong = await invokeVoiceRoute('/tts-stream', 'POST', { text: 'a'.repeat(10_001) });
    expect(tooLong.status).toBe(400);
  });

  it('POST /tts-stream streams chunked audio/mpeg immediately when chunks arrive', async () => {
    mockVoiceService.streamTextToSpeech.mockImplementationOnce(async (_text, _persona, _gender, onChunk) => {
      await onChunk(Buffer.from('chunk-1-'), { provider: 'edge', voice: 'en-US-AriaNeural', contentType: 'audio/mpeg' });
      await onChunk(Buffer.from('chunk-2'), { provider: 'edge', voice: 'en-US-AriaNeural', contentType: 'audio/mpeg' });
      return { streamed: true, provider: 'edge', voice: 'en-US-AriaNeural', contentType: 'audio/mpeg', bytes: 15 };
    });

    const res = await invokeVoiceRoute('/tts-stream', 'POST', { text: 'Walk me through your cache design.' });
    expect(res.status).toBe(200);
    expect(res.headers['x-tts-streamed']).toBe('true');
    expect(res.headers['x-tts-provider']).toBe('edge');
    expect(res.headers['transfer-encoding']).toBe('chunked');
    expect(res.body.toString()).toBe('chunk-1-chunk-2');
    expect(mockVoiceService.textToSpeech).not.toHaveBeenCalled();
  });

  it('POST /tts-stream falls back to buffered textToSpeech when streaming returns null', async () => {
    mockVoiceService.streamTextToSpeech.mockResolvedValueOnce(null);
    mockVoiceService.textToSpeech.mockResolvedValueOnce({
      audio: Buffer.from('buffered-audio'),
      contentType: 'audio/wav',
      provider: 'groq-orpheus',
      voice: 'hannah',
    });

    const res = await invokeVoiceRoute('/tts-stream', 'POST', { text: 'Fallback test' });
    expect(res.status).toBe(200);
    expect(res.headers['x-tts-streamed']).toBe('false');
    expect(res.headers['x-tts-provider']).toBe('groq-orpheus');
    expect(res.body.toString()).toBe('buffered-audio');
  });

  it('POST /tts-stream returns { fallback: true } when all TTS providers fail', async () => {
    mockVoiceService.streamTextToSpeech.mockResolvedValueOnce(null);
    mockVoiceService.textToSpeech.mockResolvedValueOnce({ fallback: true });

    const res = await invokeVoiceRoute('/tts-stream', 'POST', { text: 'No providers available' });
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ fallback: true });
  });

  it('POST /tts validates input and returns provider headers on success', async () => {
    const bad = await invokeVoiceRoute('/tts', 'POST', { text: '' });
    expect(bad.status).toBe(400);

    mockVoiceService.textToSpeech.mockResolvedValueOnce({
      audio: Buffer.from('ok-mp3'),
      contentType: 'audio/mpeg',
      provider: 'edge',
      voice: 'en-US-AriaNeural',
    });
    const ok = await invokeVoiceRoute('/tts', 'POST', { text: 'Hello candidate' });
    expect(ok.status).toBe(200);
    expect(ok.headers['x-tts-provider']).toBe('edge');
    expect(ok.headers['content-length']).toBe('6');
    expect(ok.body.toString()).toBe('ok-mp3');
  });
});
