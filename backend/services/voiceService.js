/**
 * Voice Service — Unified TTS/STT provider abstraction
 * Supports: Kokoro (local), Groq (Orpheus/Whisper), Deepgram, browser fallback
 *
 * Provider chain:
 *   TTS: Kokoro (local, free) → Groq Orpheus → Google TTS → { fallback: true }
 *   STT: Deepgram Nova-2 → Groq Whisper → { fallback: true }
 */
import 'dotenv/config';
import { getGroqClient } from '../utils/groqClient.js';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { EdgeTTS } from 'node-edge-tts';
import { respellForTts } from '../utils/technicalPronunciation.js';
import { createLogger } from '../utils/structuredLogger.js';

const logger = createLogger('voice-service');

// ─── __dirname for ESM ───
const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const TMP_AUDIO_ROOT = path.resolve(os.tmpdir());

function resolveSafeAudioPath(filePath) {
    if (typeof filePath !== 'string' || filePath.length === 0) {
        throw new Error('Valid audio file path is required');
    }

    const resolvedPath = path.resolve(filePath);
    if (!(resolvedPath === TMP_AUDIO_ROOT || resolvedPath.startsWith(`${TMP_AUDIO_ROOT}${path.sep}`))) {
        throw new Error('Audio file path must be inside system temp directory');
    }

    if (!fs.existsSync(resolvedPath)) {
        throw new Error('Valid audio file path is required');
    }

    return resolvedPath;
}

// ─── Provider availability ───
const providers = {
    kokoro:     true,  // always available — local model, no API key needed
    edge:       true,  // Microsoft Edge TTS — free human voice, no API key needed
    deepgram:   false, // REMOVED — using client-side Web Speech API (free forever)
    groq:       !!process.env.GROQ_API_KEY,
    elevenlabs: !!process.env.ELEVENLABS_API_KEY,
    openai:     !!process.env.OPENAI_API_KEY,
};

// Provider performance tracking
const providerStats = {
    elevenlabs: { successCount: 0, failCount: 0, avgLatency: 0, lastFail: 0, isHardFailure: false, isHalfOpen: false },
    openai: { successCount: 0, failCount: 0, avgLatency: 0, lastFail: 0, isHardFailure: false, isHalfOpen: false },
    edge: { successCount: 0, failCount: 0, avgLatency: 0, lastFail: 0, isHardFailure: false, isHalfOpen: false },
    kokoro: { successCount: 0, failCount: 0, avgLatency: 0, lastFail: 0, isHardFailure: false, isHalfOpen: false },
    groq: { successCount: 0, failCount: 0, avgLatency: 0, lastFail: 0, isHardFailure: false, isHalfOpen: false },
};

const PROVIDER_COOLDOWN_MS = 60000; // 1 minute cooldown after failures
const CIRCUIT_BREAKER_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes circuit breaker for hard errors (403, repeated failures)

const groq = providers.groq ? getGroqClient() : null;

// ─── Kokoro TTS — lazy-loaded singleton (Promise-based, no polling race) ───
let _kokoroInstance = null;
let _kokoroInitFailed = false;
let _kokoroInitPromise = null; // shared Promise prevents race condition

const KOKORO_RETRY_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes before retrying after init failure
let _kokoroFailedAt = 0;

async function getKokoroTTS() {
    // If previously failed, allow retry after cooldown period
    if (_kokoroInitFailed) {
        if (Date.now() - _kokoroFailedAt < KOKORO_RETRY_COOLDOWN_MS) return null;
        // Cooldown elapsed — reset and allow retry
        _kokoroInitFailed = false;
        logger.info('Kokoro retry cooldown elapsed, attempting re-initialization');
    }
    if (_kokoroInstance) return _kokoroInstance;

    // All concurrent callers share the same init Promise —
    // no polling, no returning null while init is still running.
    if (_kokoroInitPromise) {
        await _kokoroInitPromise;
        return _kokoroInstance;
    }

    _kokoroInitPromise = (async () => {
        try {
            const { KokoroTTS } = await import('kokoro-js');
            logger.info('Kokoro loading model (first-time, ~2s)');
            _kokoroInstance = await KokoroTTS.from_pretrained(
                'onnx-community/Kokoro-82M-v1.0-ONNX',
                { dtype: 'q8', device: 'cpu' }
            );
            logger.info('Kokoro model ready');
            _kokoroFailedAt = 0; // Clear failure timestamp on success
            return _kokoroInstance;
        } catch (err) {
            console.warn('[Kokoro] Init failed (will use fallback providers):', err.message?.substring(0, 120));
            _kokoroInitFailed = true;
            _kokoroFailedAt = Date.now();
            return null;
        } finally {
            _kokoroInitPromise = null; // allow retry on next call if init failed
        }
    })();

    return _kokoroInitPromise;
}

// ─── Voice Presets ───
const ELEVENLABS_VOICES = {
    female: { friendly: 'Rachel', analytical: 'Freya', formal: 'Mimi', casual: 'Nicole', default: 'Rachel' },
    male:   { friendly: 'Clyde', analytical: 'Drew', formal: 'Fin', casual: 'Brian', default: 'Clyde' }
};

const ELEVENLABS_VOICE_IDS = {
    'Rachel': '21m00Tcm4TlvDq8ikWAM',
    'Freya': 'jsCqWAovK2zikvvJCGLz',
    'Mimi': 'zrHiDhphv9ZnVXBqCLjz',
    'Nicole': 'piTKgcLEGmPE4e6mJC43',
    'Clyde': '2EiwWnXFnvU5JabPnv8n',
    'Drew': '29vD33N1CtxCmqQRPOHJ',
    'Fin': 'pNInz6obpgDQGcFmaJgB',
    'Brian': 'nPczCjzI2devNBz1zQrb'
};

const OPENAI_VOICES = {
    female: { friendly: 'nova', analytical: 'shimmer', formal: 'alloy', casual: 'nova', default: 'nova' },
    male:   { friendly: 'echo', analytical: 'onyx', formal: 'fable', casual: 'echo', default: 'echo' }
};

const GROQ_VOICES = {
    female: {
        friendly:   'hannah',  // Warm, empathetic, natural
        analytical: 'diana',   // Crisp, measured, intellectual
        formal:     'diana',   // Professional, clear
        casual:     'autumn',  // Conversational, relaxed, peer-to-peer
        default:    'hannah',
    },
    male: {
        friendly:   'austin',  // Warm, personable, engaging
        analytical: 'daniel',  // Deep, measured, analytical lead
        formal:     'daniel',  // Authoritative, structured
        casual:     'troy',    // Modern, crisp, energetic
        default:    'austin',
    }
};

// Kokoro voice mapping — Grade-A/B voices selected for interview personas
// af_ = American Female, am_ = American Male, bf_ = British Female, bm_ = British Male
const KOKORO_VOICES = {
    female: {
        friendly:   'af_heart',    // Grade A — warm, natural ❤️
        analytical: 'af_bella',    // Grade A- — clear, professional 🔥
        formal:     'bf_emma',     // Grade B- — British, formal 🚺
        casual:     'af_nicole',   // Grade B- — relaxed, casual 🎧
        default:    'af_heart',
    },
    male: {
        friendly:   'am_puck',     // Grade C+ — warm male
        analytical: 'am_michael',  // Grade C+ — professional
        formal:     'bm_george',   // Grade C  — British, formal
        casual:     'am_fenrir',   // Grade C+ — confident
        default:    'am_michael',
    }
};



// ── Pre-generated Static Reaction Audio Clips (preloaded into RAM to eliminate sync disk I/O) ──
const staticReactionsMap = new Map();
const staticReactionBuffers = new Map();
try {
    const staticReactionsPath = path.resolve(__dirname, '../data/pregeneratedReactionLines.json');
    if (fs.existsSync(staticReactionsPath)) {
        const lines = JSON.parse(fs.readFileSync(staticReactionsPath, 'utf8'));
        for (const item of lines) {
            const key = item.text.toLowerCase().replace(/[^a-z0-9]/g, '');
            staticReactionsMap.set(key, item.id);
            const clipPath = path.resolve(__dirname, `../data/static-reactions/${item.id}.mp3`);
            if (fs.existsSync(clipPath)) {
                staticReactionBuffers.set(item.id, fs.readFileSync(clipPath));
            }
        }
    }
} catch (e) {
    console.warn('[voiceService] Failed to load static reactions index:', e.message);
}

// Helper to normalize gender
function normalizeGender(gender) {
    const n = String(gender || '').trim().toLowerCase();
    return (n === 'male' || n === 'man') ? 'male' : 'female';
}

// ─────────────────────────────────────────────────────────
// PUBLIC API
// ─────────────────────────────────────────────────────────

/**
 * Get available voice providers
 */
export function getAvailableProviders() {
    return {
        tts: {
            elevenlabs: providers.elevenlabs,
            openai:  providers.openai,
            groq:    providers.groq,
            edge:    providers.edge,
            kokoro:  providers.kokoro && !_kokoroInitFailed,
            browser: true,
        },
        stt: {
            browser: true,
            groq: providers.groq,
        },
        recommended: {
            tts: providers.edge ? 'edge' : providers.groq ? 'groq' : (providers.kokoro && !_kokoroInitFailed) ? 'kokoro' : 'browser',
            stt: 'browser',
        }
    };
}

// ── LRU TTS in-memory audio cache with Byte Budget ──
const ttsAudioCache = new Map();
const MAX_TTS_CACHE_ITEMS = 150;
const MAX_TTS_CACHE_BYTES = 30 * 1024 * 1024; // 30 MB maximum memory budget for uncompressed audio
let currentCacheBytes = 0;

function setTtsCacheEntry(cacheKey, entry) {
    const audioBuffer = entry?.audio;
    const entryBytes = Buffer.isBuffer(audioBuffer)
        ? audioBuffer.length
        : (typeof audioBuffer === 'string' ? Buffer.byteLength(audioBuffer) : 0);

    if (ttsAudioCache.has(cacheKey)) {
        const oldEntry = ttsAudioCache.get(cacheKey);
        currentCacheBytes = Math.max(0, currentCacheBytes - (oldEntry?._byteSize || 0));
        ttsAudioCache.delete(cacheKey);
    }

    while ((currentCacheBytes + entryBytes > MAX_TTS_CACHE_BYTES || ttsAudioCache.size >= MAX_TTS_CACHE_ITEMS) && ttsAudioCache.size > 0) {
        const oldestKey = ttsAudioCache.keys().next().value;
        const oldestEntry = ttsAudioCache.get(oldestKey);
        currentCacheBytes = Math.max(0, currentCacheBytes - (oldestEntry?._byteSize || 0));
        ttsAudioCache.delete(oldestKey);
    }

    currentCacheBytes = Math.max(0, currentCacheBytes + entryBytes);
    entry._byteSize = entryBytes;
    ttsAudioCache.set(cacheKey, entry);
}

/**
 * Inspect in-memory TTS audio cache metrics
 */
export function getTtsCacheStats() {
    return {
        itemCount: ttsAudioCache.size,
        currentBytes: currentCacheBytes,
        maxBytes: MAX_TTS_CACHE_BYTES,
        maxItems: MAX_TTS_CACHE_ITEMS,
    };
}

/**
 * Normalizes text for speech synthesis:
 * - Strips code blocks, inline backticks, markdown styling (#, **, _, links, bullets)
 * - Expands programming complexity notations (O(1) -> "O of 1", O(n log n) -> "O of N log N")
 * - Expands equality / comparison symbols
 * - Removes emojis and URLs so speech engines don't stumble
 */
export function cleanTextForSpeech(text, options = {}) {
    if (!text || typeof text !== 'string') return '';
    let clean = text;

    // Code blocks -> replace with spoken transition
    clean = clean.replace(/```[\s\S]*?```/g, 'here is the code.');

    // Inline code backticks: `variable` -> variable
    clean = clean.replace(/`([^`]+)`/g, '$1');

    // Markdown headers: # Title -> Title
    clean = clean.replace(/^#{1,6}\s+/gm, '');

    // Bold / italic markdown: **text** or *text* -> text
    clean = clean.replace(/\*\*([^*]+)\*\*/g, '$1');
    clean = clean.replace(/\*([^*]+)\*/g, '$1');
    clean = clean.replace(/(^|[\s(])__([^_\n]+)__(?=$|[\s.,!?;:)])/g, '$1$2');
    clean = clean.replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s.,!?;:)])/g, '$1$2');

    // Markdown links: [text](url) -> text
    clean = clean.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');

    // Bullet points & numbered lists: "- item" / "1. item" -> "item"
    clean = clean.replace(/^\s*[-*+]\s+/gm, '');
    clean = clean.replace(/^\s*\d+\.\s+/gm, '');

    // Common algorithmic complexity & syntax expansions for natural speech
    clean = clean.replace(/\bO\(1\)/gi, 'O of 1');
    clean = clean.replace(/\bO\(n\)/gi, 'O of N');
    clean = clean.replace(/\bO\(n\^2\)/gi, 'O of N squared');
    clean = clean.replace(/\bO\(n\s*log\s*n\)/gi, 'O of N log N');
    clean = clean.replace(/\bO\(log\s*n\)/gi, 'O of log N');
    clean = clean.replace(/\bO\(([^)]+)\)/gi, 'O of $1');
    clean = clean.replace(/!==?/g, ' does not equal ');
    clean = clean.replace(/===?/g, ' equals ');
    clean = clean.replace(/&&/g, ' and ');
    clean = clean.replace(/\|\|/g, ' or ');
    clean = clean.replace(/=>/g, ' yields ');
    clean = clean.replace(/<=/g, ' is less than or equal to ');
    clean = clean.replace(/>=/g, ' is greater than or equal to ');

    // URLs
    clean = clean.replace(/https?:\/\/\S+/gi, '');

    // Phonetic technical respellings (per provider awareness: Orpheus vs Edge)
    clean = respellForTts(clean, { provider: options?.provider || 'edge' });

    // Emojis and miscellaneous non-verbal symbols
    clean = clean.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '');

    // Collapse multiple whitespace
    return clean.replace(/\s+/g, ' ').trim();
}

// Edge Azure Neural voice mapping — shared between buffered & streaming TTS
const EDGE_VOICES = {
    female: {
        friendly:   'en-US-AriaNeural',               // Voice-matched to static clips
        analytical: 'en-US-AriaNeural',               // Clear, professional
        formal:     'en-GB-SoniaNeural',              // British, authoritative
        casual:     'en-US-AriaNeural',               // Natural, conversational
        default:    'en-US-AriaNeural',
    },
    male: {
        friendly:   'en-US-GuyNeural',                // Warm, natural
        analytical: 'en-US-ChristopherNeural',        // Clear, measured
        formal:     'en-GB-RyanNeural',               // British, professional
        casual:     'en-US-EricNeural',               // Relaxed, approachable
        default:    'en-US-GuyNeural',
    },
};

function isProviderInCooldown(provider) {
    const stats = providerStats[provider];
    if (!stats) return false;
    const cooldown = (stats.isHardFailure || stats.failCount >= 2)
        ? CIRCUIT_BREAKER_COOLDOWN_MS
        : PROVIDER_COOLDOWN_MS;
    const inCooldown = Date.now() - stats.lastFail < cooldown;
    if (!inCooldown && (stats.isHardFailure || stats.failCount > 0)) {
        stats.isHalfOpen = true;
        return false;
    }
    return inCooldown;
}

function updateProviderStats(provider, success, latency = 0, isHard = false) {
    const stats = providerStats[provider];
    if (!stats) return;

    if (success) {
        stats.successCount++;
        stats.isHardFailure = false;
        stats.isHalfOpen = false;
        stats.failCount = 0;
        stats.avgLatency = (stats.avgLatency * (stats.successCount - 1) + latency) / stats.successCount;
    } else {
        const wasHalfOpen = stats.isHalfOpen;
        stats.isHalfOpen = false;
        stats.lastFail = Date.now();

        if (wasHalfOpen || isHard || stats.failCount >= 1) {
            stats.isHardFailure = true;
            stats.failCount = Math.max(stats.failCount + 1, 2);
            console.warn(`[TTS] ⚡ Circuit breaker re-tripped for ${provider} (half-open probe failed or hard error: ${isHard ? 'hard' : 'probe'}) — 15m cooldown applied`);
        } else {
            stats.failCount++;
        }
    }
}

const DEFAULT_TTS_PROVIDER_ORDER = ['elevenlabs', 'openai', 'edge', 'groq', 'kokoro'];
const VALID_TTS_PROVIDERS = new Set(['elevenlabs', 'openai', 'edge', 'groq', 'groq-orpheus', 'kokoro']);

export function getTtsProviderOrder(rawOrder = process.env.TTS_PROVIDER_ORDER) {
    if (!rawOrder || typeof rawOrder !== 'string') return [...DEFAULT_TTS_PROVIDER_ORDER];
    const parsed = rawOrder
        .split(',')
        .map((p) => p.trim().toLowerCase())
        .map((p) => (p === 'groq-orpheus' ? 'groq' : p))
        .filter((p) => VALID_TTS_PROVIDERS.has(p));
    return parsed.length > 0 ? [...new Set(parsed)] : [...DEFAULT_TTS_PROVIDER_ORDER];
}

/**
 * True chunked streaming TTS for low TTFB on live follow-ups.
 * Streams MP3 chunks via onChunk(chunk, meta) as soon as Edge TTS emits them.
 * If nothing has been emitted yet and Edge fails, returns null so callers can
 * transparently fall back to buffered textToSpeech().
 */
export async function streamTextToSpeech(text, persona = 'friendly', gender = 'female', onChunk, options = {}) {
    if (!text || String(text).trim().length === 0) throw new Error('Text is required for TTS');
    if (typeof onChunk !== 'function') throw new Error('onChunk callback is required');

    const cleanText = cleanTextForSpeech(String(text), { provider: 'edge' });
    if (!cleanText) throw new Error('Text is required for TTS');

    const g = normalizeGender(gender);
    const textHash = crypto.createHash('sha256').update(cleanText).digest('hex');
    const cacheKey = `${persona}:${g}:auto:en:${textHash}`;

    // Fast path 1: LRU cache hit (single chunk, 0ms TTFB)
    if (ttsAudioCache.has(cacheKey)) {
        const cached = ttsAudioCache.get(cacheKey);
        ttsAudioCache.delete(cacheKey);
        ttsAudioCache.set(cacheKey, cached);
        await onChunk(cached.audio, { provider: cached.provider, voice: cached.voice || '', contentType: cached.contentType || 'audio/mpeg' });
        return { streamed: true, provider: cached.provider, voice: cached.voice || '', contentType: cached.contentType || 'audio/mpeg', bytes: cached.audio.length };
    }

    // Fast path 2: static reaction clip (single chunk, 0ms TTFB)
    const normTextKey = cleanText.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (g === 'female' && !options?.skipStaticClips && staticReactionsMap.has(normTextKey)) {
        const clipId = staticReactionsMap.get(normTextKey);
        const clipBuffer = staticReactionBuffers.get(clipId);
        if (clipBuffer) {
            await onChunk(clipBuffer, { provider: 'static-reaction-clip', voice: 'pinned-neural', contentType: 'audio/mpeg' });
            setTtsCacheEntry(cacheKey, { audio: clipBuffer, contentType: 'audio/mpeg', provider: 'static-reaction-clip', voice: 'pinned-neural' });
            return { streamed: true, provider: 'static-reaction-clip', voice: 'pinned-neural', contentType: 'audio/mpeg', bytes: clipBuffer.length };
        }
    }

    // Streaming path: Edge TTS true chunk forwarding (skip if another provider is prioritized before Edge)
    const providerOrder = getTtsProviderOrder();
    const edgeIdx = providerOrder.indexOf('edge');
    const higherPriorityReady = providerOrder
        .slice(0, edgeIdx === -1 ? providerOrder.length : edgeIdx)
        .some((name) => {
            if (name === 'elevenlabs') return providers.elevenlabs && !isProviderInCooldown('elevenlabs');
            if (name === 'openai') return providers.openai && !isProviderInCooldown('openai');
            if (name === 'kokoro') return providers.kokoro && !isProviderInCooldown('kokoro');
            if (name === 'groq') return providers.groq && !isProviderInCooldown('groq');
            return false;
        });
    const canStreamEdge = edgeIdx !== -1 && providers.edge && !higherPriorityReady && !isProviderInCooldown('edge');
    if (!canStreamEdge) return null;

    const voice = (EDGE_VOICES[g] || EDGE_VOICES.female)[persona] || (EDGE_VOICES[g] || EDGE_VOICES.female).default;
    const baseRate = g === 'male' ? '-3%' : '-2%';
    const basePitch = g === 'male' ? '-2Hz' : '+2Hz';
    const isQuestion = cleanText.trim().endsWith('?');
    const edgeOutputFormat = process.env.EDGE_TTS_OUTPUT_FORMAT || 'audio-24khz-48kbitrate-mono-mp3';

    const tts = new EdgeTTS({
        voice,
        lang: 'en-US',
        rate: isQuestion ? '-5%' : baseRate,
        pitch: isQuestion ? '+4Hz' : basePitch,
        outputFormat: edgeOutputFormat,
    });

    if (typeof tts.streamAudio !== 'function') return null;

    const t0 = Date.now();
    const collectedChunks = [];
    let bytesSent = 0;
    let firstChunkMs = null;

    try {
        for await (const chunk of tts.streamAudio(cleanText)) {
            if (options?.isAborted?.()) {
                return { streamed: bytesSent > 0, aborted: true, provider: 'edge', voice, bytes: bytesSent };
            }
            if (!Buffer.isBuffer(chunk) || chunk.length === 0) continue;
            if (firstChunkMs === null) firstChunkMs = Date.now() - t0;
            collectedChunks.push(chunk);
            bytesSent += chunk.length;
            await onChunk(chunk, { provider: 'edge', voice, contentType: 'audio/mpeg' });
        }

        if (bytesSent === 0) {
            updateProviderStats('edge', false);
            return null;
        }

        const totalMs = Date.now() - t0;
        updateProviderStats('edge', true, totalMs);
        setTtsCacheEntry(cacheKey, { audio: Buffer.concat(collectedChunks), contentType: 'audio/mpeg', provider: 'edge', voice });
        logger.info('TTS stream succeeded', { provider: 'edge', voice, ttfbMs: firstChunkMs, totalMs, bytes: bytesSent });
        return { streamed: true, provider: 'edge', voice, contentType: 'audio/mpeg', bytes: bytesSent, ttfbMs: firstChunkMs };
    } catch (err) {
        const errMsg = (err && err.message) ? err.message : String(err);
        const isHard = /403|forbidden|401|unauthorized|429|too many requests|500|502|503|504|timeout|etimedout|esockettimedout/i.test(errMsg);
        updateProviderStats('edge', false, 0, isHard);
        console.warn('[TTS-Stream] Edge stream failed:', errMsg?.substring(0, 150));
        if (bytesSent > 0) {
            return { streamed: true, truncated: true, provider: 'edge', voice, bytes: bytesSent };
        }
        return null;
    }
}

/**
 * Text-to-Speech — returns audio buffer
 * Chain: ElevenLabs → OpenAI → Edge TTS → Groq Orpheus → Kokoro (local) → { fallback: true }
 * When fallback: true is returned, the frontend should use browser speechSynthesis.
 * Intelligent provider selection based on availability and performance.
 */
export async function textToSpeech(text, persona = 'friendly', preferredProvider = null, _language = 'en', gender = 'female', options = {}) {
    if (!text || String(text).trim().length === 0) throw new Error('Text is required for TTS');

    const cleanText = cleanTextForSpeech(String(text), { provider: preferredProvider });
    if (!cleanText) throw new Error('Text is required for TTS');

    const g = normalizeGender(gender);
    const providerKey = String(preferredProvider || 'auto').trim().toLowerCase() || 'auto';
    const langKey = String(_language || 'en').trim().toLowerCase() || 'en';
    const textHash = crypto.createHash('sha256').update(cleanText).digest('hex');
    const cacheKey = `${persona}:${g}:${providerKey}:${langKey}:${textHash}`;

    // ⚡ Fast path: Return cached synthesized audio buffer (0ms latency, refresh LRU)
    if (ttsAudioCache.has(cacheKey)) {
        logger.debug('TTS cache hit', { preview: cleanText.substring(0, 35) });
        const cached = ttsAudioCache.get(cacheKey);
        ttsAudioCache.delete(cacheKey);
        ttsAudioCache.set(cacheKey, cached);
        return cached;
    }

    // ⚡ Pre-generated reaction clip fast path: Zero API quota, instant disk audio
    // Only serve when matching the pinned pilot female neural persona and not in browser fallback mode
    const normTextKey = cleanText.toLowerCase().replace(/[^a-z0-9]/g, '');
    const canUseStaticClips = g === 'female' && preferredProvider !== 'browser' && !options?.skipStaticClips;
    if (canUseStaticClips && staticReactionsMap.has(normTextKey)) {
        const clipId = staticReactionsMap.get(normTextKey);
        const clipBuffer = staticReactionBuffers.get(clipId);
        if (clipBuffer) {
            logger.debug('TTS static reaction clip hit', { preview: cleanText.substring(0, 35), clipId });
            const entry = { audio: clipBuffer, contentType: 'audio/mpeg', provider: 'static-reaction-clip', voice: 'pinned-neural' };
            setTtsCacheEntry(cacheKey, entry);
            return entry;
        }
    }

    const isInCooldown = isProviderInCooldown;
    const updateStats = updateProviderStats;

    // Helper: try a provider, log result
    const tryProvider = async (name, fn) => {
        try {
            const t0 = Date.now();
            const result = await fn();
            if (result) {
                const latency = Date.now() - t0;
                updateStats(name, true, latency);
                logger.info('TTS provider succeeded', { provider: name, latencyMs: latency, voice: result.voice || 'default' });
                return result;
            }
            updateStats(name, false);
            console.warn(`[TTS] ✗ ${name} returned null`);
        } catch (err) {
            const errMsg = (err && err.message) ? err.message : (typeof err === 'string' ? err : JSON.stringify(err));
            console.warn(`[TTS] ✗ ${name} failed:`, errMsg?.substring(0, 150));
            const isHard = /403|forbidden|401|unauthorized|429|too many requests|500|502|503|504|timeout|etimedout|esockettimedout/i.test(errMsg);
            updateStats(name, false, 0, isHard);
        }
        return null;
    };

    // Provider chain — respects TTS_PROVIDER_ORDER env var (e.g. "kokoro,edge,groq" for 100% unified
    // Kokoro-82M voices with pre-generated anchor clips on high-RAM hosts; defaults to Edge-first).
    const providerOrder = preferredProvider
        ? [String(preferredProvider).trim().toLowerCase() === 'groq-orpheus' ? 'groq' : String(preferredProvider).trim().toLowerCase()]
        : getTtsProviderOrder();

    const isQuestionOrLongText = cleanText.trim().endsWith('?') || cleanText.length > 50 || cleanText.split(/\s+/).filter(Boolean).length > 4;
    let result = null;

    for (const providerName of providerOrder) {
        if (result) break;
        if (isInCooldown(providerName)) continue;

        if (providerName === 'elevenlabs' && providers.elevenlabs) {
            result = await tryProvider('elevenlabs', () => elevenLabsTTS(cleanText, persona, g));
        } else if (providerName === 'openai' && providers.openai) {
            result = await tryProvider('openai', () => openAITTS(cleanText, persona, g));
        } else if (providerName === 'edge' && providers.edge) {
            result = await tryProvider('edge', () => edgeNeuralTTS(cleanText, persona, g));
        } else if (providerName === 'groq' && providers.groq && (preferredProvider || isQuestionOrLongText)) {
            result = await tryProvider('groq', () => groqOrpheusTTS(cleanText, persona, g));
        } else if (providerName === 'kokoro') {
            result = await tryProvider('kokoro', () => kokoroTTS(cleanText, persona, g));
        }
    }

    if (result && result.audio) {
        setTtsCacheEntry(cacheKey, result);
        return result;
    }

    // All server-side TTS failed — signal frontend to use browser speechSynthesis
    console.warn('[TTS] ⚠ All providers failed — falling back to browser speechSynthesis');
    return { fallback: true };
}

export const WHISPER_DOMAIN_VOCABULARY_PROMPT = "Technical interview discussing Kubernetes, K8s, Redis, Kafka, BigQuery, gRPC, PostgreSQL, Postgres, MySQL, NoSQL, DynamoDB, MongoDB, Elasticsearch, GraphQL, Docker, kubectl, Terraform, CI/CD, NGINX, WebSockets, REST API, OAuth2, JWT, PyTorch, PySpark, TensorFlow, microservices, AWS Lambda, Next.js, TypeScript, ACID, CAP theorem, B-tree, idempotency, consistent hashing, rate limiting, sharding, O(1), O(n), O(log n), N+1.";

/**
 * Speech-to-Text from audio file
 * Primary STT is handled client-side via Web Speech API.
 * When client-side STT is unavailable (Firefox, Safari, Mobile), this server endpoint
 * transcribes using Groq Whisper (large-v3-turbo) for ultra-fast, 99% accuracy.
 */
export async function speechToText(filePath, _preferredProvider = null, options = {}) {
    if (providers.groq && groq && filePath) {
        try {
            const resolvedOptions = typeof options === 'string' ? { prompt: options } : (options || {});
            const isFeatureEnabled = process.env.FEATURE_STT_CORRECTION !== 'false' &&
                                    process.env.FEATURE_STT_CORRECTION !== '0' &&
                                    process.env.FEATURE_AI_INTERVIEW_STT_CORRECTION !== 'false';
            const effectivePrompt = resolvedOptions.prompt || (isFeatureEnabled ? WHISPER_DOMAIN_VOCABULARY_PROMPT : null);

            const res = await _groqWhisperSTT(filePath, { ...resolvedOptions, prompt: effectivePrompt });
            if (!res.text?.trim()) {
                throw new Error('Groq Whisper returned an empty transcript');
            }
            return {
                text: res.text,
                language: res.language || 'en',
                provider: 'groq-whisper',
                confidence: 0.98,
            };
        } catch (err) {
            console.warn('[STT] Groq Whisper failed:', err.message?.substring(0, 100));
        }
    }
    return { fallback: true, text: '' };
}



// ─────────────────────────────────────────────────────────
// PRIVATE IMPLEMENTATIONS
// ─────────────────────────────────────────────────────────

// ── Text chunking utilities ──
function chunkText(text, maxLength) {
    const chunks = [];
    let current = text.trim();
    while (current.length > maxLength) {
        let idx = current.lastIndexOf('.', maxLength);
        if (idx === -1) idx = current.lastIndexOf('?', maxLength);
        if (idx === -1) idx = current.lastIndexOf('!', maxLength);
        if (idx === -1) idx = current.lastIndexOf('\n', maxLength);
        if (idx === -1 || idx < maxLength * 0.5) {
            const comma = current.lastIndexOf(',', maxLength);
            idx = (comma > maxLength * 0.5) ? comma + 1 : (current.lastIndexOf(' ', maxLength) || maxLength);
        } else {
            idx += 1;
        }
        chunks.push(current.substring(0, idx).trim());
        current = current.substring(idx).trim();
    }
    if (current.length > 0) chunks.push(current);
    return chunks;
}

/**
 * Trims leading and trailing silence from 16-bit PCM WAV buffers.
 * Eliminates 100-300ms of dead air produced by models like Orpheus and Kokoro.
 * Keeps a small safety margin (default 15ms) to preserve the onset of plosive consonants.
 */
export function trimWavSilence(buffer, threshold = 350, marginMs = 15) {
    if (!buffer || buffer.length <= 44) return buffer;
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
        return buffer;
    }

    let dataOffset = 12;
    let dataLength = 0;
    while (dataOffset < buffer.length - 8) {
        const chunkId = buffer.toString('ascii', dataOffset, dataOffset + 4);
        const chunkSize = buffer.readUInt32LE(dataOffset + 4);
        if (chunkId === 'data') {
            dataOffset += 8;
            dataLength = chunkSize;
            break;
        }
        dataOffset += 8 + chunkSize;
    }

    if (dataLength === 0 || dataOffset >= buffer.length) {
        dataOffset = 44;
    }

    const sampleRate = buffer.readUInt32LE(24) || 24000;
    const channels = buffer.readUInt16LE(22) || 1;
    const bitsPerSample = buffer.readUInt16LE(34) || 16;
    if (bitsPerSample !== 16) return buffer;

    const bytesPerSample = 2 * channels;
    const totalSamples = Math.floor((buffer.length - dataOffset) / bytesPerSample);
    if (totalSamples <= 0) return buffer;

    const marginSamples = Math.floor((sampleRate * marginMs) / 1000);

    let firstSample = 0;
    for (let i = 0; i < totalSamples; i++) {
        let maxAmp = 0;
        for (let ch = 0; ch < channels; ch++) {
            const bytePos = dataOffset + (i * bytesPerSample) + (ch * 2);
            if (bytePos + 1 < buffer.length) {
                const amp = Math.abs(buffer.readInt16LE(bytePos));
                if (amp > maxAmp) maxAmp = amp;
            }
        }
        if (maxAmp > threshold) {
            firstSample = Math.max(0, i - marginSamples);
            break;
        }
    }

    let lastSample = totalSamples - 1;
    for (let i = totalSamples - 1; i >= firstSample; i--) {
        let maxAmp = 0;
        for (let ch = 0; ch < channels; ch++) {
            const bytePos = dataOffset + (i * bytesPerSample) + (ch * 2);
            if (bytePos + 1 < buffer.length) {
                const amp = Math.abs(buffer.readInt16LE(bytePos));
                if (amp > maxAmp) maxAmp = amp;
            }
        }
        if (maxAmp > threshold) {
            lastSample = Math.min(totalSamples - 1, i + marginSamples);
            break;
        }
    }

    if (firstSample === 0 && lastSample === totalSamples - 1) {
        return buffer;
    }

    const startByte = dataOffset + (firstSample * bytesPerSample);
    const endByte = dataOffset + ((lastSample + 1) * bytesPerSample);
    const trimmedPcm = buffer.subarray(startByte, Math.min(buffer.length, endByte));

    const header = Buffer.from(buffer.subarray(0, dataOffset));
    const out = Buffer.concat([header, trimmedPcm]);
    out.writeUInt32LE(out.length - 8, 4);
    if (dataOffset >= 44) {
        out.writeUInt32LE(trimmedPcm.length, dataOffset - 4);
    }

    return out;
}

function findWavDataOffset(buffer) {
    if (!buffer || buffer.length <= 44) return 44;
    if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE') {
        return 44;
    }
    let offset = 12;
    while (offset < buffer.length - 8) {
        const chunkId = buffer.toString('ascii', offset, offset + 4);
        const chunkSize = buffer.readUInt32LE(offset + 4);
        if (chunkId === 'data') {
            return offset + 8 <= buffer.length ? offset + 8 : 44;
        }
        offset += 8 + chunkSize + (chunkSize % 2);
    }
    return 44;
}

function combineWavContent(buffers) {
    if (!buffers || buffers.length === 0) return Buffer.alloc(0);
    const trimmedBuffers = buffers.map(b => trimWavSilence(b));
    if (trimmedBuffers.length === 1) return trimmedBuffers[0];
    const firstDataOffset = findWavDataOffset(trimmedBuffers[0]);
    const header = Buffer.from(trimmedBuffers[0].subarray(0, firstDataOffset));
    const pcmData = trimmedBuffers.map(b => {
        const dataStart = findWavDataOffset(b);
        return b.length > dataStart ? b.subarray(dataStart) : Buffer.alloc(0);
    });
    const combined = Buffer.concat(pcmData);
    const out = Buffer.concat([header, combined]);
    if (out.length >= 8) {
        out.writeUInt32LE(out.length - 8, 4);
    }
    if (firstDataOffset >= 44 && out.length >= firstDataOffset) {
        out.writeUInt32LE(combined.length, firstDataOffset - 4);
    }
    return trimWavSilence(out);
}

async function elevenLabsTTS(text, persona, gender = 'female') {
    const genderDict = ELEVENLABS_VOICES[gender] || ELEVENLABS_VOICES.female;
    const voiceName = genderDict[persona] || genderDict.default;
    const voiceId = ELEVENLABS_VOICE_IDS[voiceName];

    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`, {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: {
            'Content-Type': 'application/json',
            'xi-api-key': process.env.ELEVENLABS_API_KEY
        },
        body: JSON.stringify({
            text: text,
            model_id: "eleven_turbo_v2_5",
            voice_settings: {
                similarity_boost: 0.75,
                stability: 0.5,
                style: 0.0,
                use_speaker_boost: true
            }
        })
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`ElevenLabs API error: ${response.status} ${response.statusText} ${errText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return { audio: buffer, contentType: 'audio/mpeg', provider: 'elevenlabs', voice: voiceName };
}

async function openAITTS(text, persona, gender = 'female') {
    const genderDict = OPENAI_VOICES[gender] || OPENAI_VOICES.female;
    const voice = genderDict[persona] || genderDict.default;

    const response = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST',
        signal: AbortSignal.timeout(20000),
        headers: {
            'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model: 'tts-1',
            input: text,
            voice: voice,
            response_format: 'mp3'
        })
    });

    if (!response.ok) {
        const errText = await response.text().catch(() => '');
        throw new Error(`OpenAI TTS API error: ${response.status} ${response.statusText} ${errText}`);
    }

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    return { audio: buffer, contentType: 'audio/mpeg', provider: 'openai', voice };
}

async function synthesizeEdgeToBuffer(tts, textToSynthesize) {
    if (typeof tts.streamAudio === 'function') {
        try {
            const chunks = [];
            for await (const chunk of tts.streamAudio(textToSynthesize)) {
                if (Buffer.isBuffer(chunk)) {
                    chunks.push(chunk);
                }
            }
            if (chunks.length > 0) {
                return Buffer.concat(chunks);
            }
        } catch (streamErr) {
            console.warn('[EdgeTTS] In-memory stream failed, trying file fallback:', streamErr.message);
        }
    }

    // Disk fallback if streamAudio is not available or failed
    const tempFilePath = path.join(TMP_AUDIO_ROOT, `edge-tts-${Date.now()}-${crypto.randomBytes(8).toString('hex')}.mp3`);
    try {
        await tts.ttsPromise(textToSynthesize, tempFilePath);
        const buffer = await fs.promises.readFile(tempFilePath);
        return buffer;
    } finally {
        fs.promises.unlink(tempFilePath).catch(() => {});
    }
}

async function edgeNeuralTTS(text, persona, gender = 'female') {
    const voice = (EDGE_VOICES[gender] || EDGE_VOICES.female)[persona] || (EDGE_VOICES[gender] || EDGE_VOICES.female).default;
    
    // --- Prosody variation for natural, human-like speech ---
    // Base prosody values (warm and conversational, not robotic)
    const baseRate = gender === 'male' ? '-3%' : '-2%';
    const basePitch = gender === 'male' ? '-2Hz' : '+2Hz';
    
    const edgeOutputFormat = process.env.EDGE_TTS_OUTPUT_FORMAT || 'audio-24khz-48kbitrate-mono-mp3';

    // For short text (single sentence), or concise 2-sentence text without a cached static prefix,
    // synthesize in a SINGLE WebSocket request to cut handshake overhead & avoid Edge 429 bursts.
    const sentences = text.split(/(?<=[.!?])\s+/).map(s => s.trim()).filter(Boolean);
    const hasStaticFirstSentence = gender === 'female' && sentences.length > 1 &&
        staticReactionsMap.has(sentences[0].toLowerCase().replace(/[^a-z0-9]/g, ''));

    if (sentences.length <= 1 || (!hasStaticFirstSentence && sentences.length <= 2 && text.length <= 220)) {
        const isQuestion = text.trim().endsWith('?');
        const tts = new EdgeTTS({
            voice,
            lang: 'en-US',
            rate: isQuestion ? '-5%' : baseRate,
            pitch: isQuestion ? '+4Hz' : basePitch,
            outputFormat: edgeOutputFormat
        });

        const buffer = await synthesizeEdgeToBuffer(tts, text);
        return { audio: buffer, contentType: 'audio/mpeg', provider: 'edge', voice };
    }
    
    // Multi-sentence: apply per-sentence prosody variation for natural cadence
    // Fetch all sentences concurrently to reduce latency
    const synthesisPromises = sentences.map(async (sentence, i) => {
        if (!sentence.trim()) return null;
        
        const isQuestion = sentence.trim().endsWith('?');
        const isExclamation = sentence.trim().endsWith('!');
        const isFirst = i === 0;
        
        // Deterministic prosody variation from sentence hash (reproducible & cache-friendly)
        let hash = 0;
        for (let ch = 0; ch < sentence.length; ch++) {
            hash = ((hash << 5) - hash + sentence.charCodeAt(ch)) | 0;
        }
        const rateJitter = (Math.abs(hash) % 7) - 3;        // deterministic -3..+3%
        const pitchJitter = (Math.abs(hash >> 4) % 7) - 3;  // deterministic -3..+3Hz

        // Rate variation: questions slightly slower, first sentence warm/slow
        let ratePercent = gender === 'male' ? -3 : -2;
        ratePercent += rateJitter;
        if (isQuestion) ratePercent -= 3;
        if (isFirst) ratePercent -= 2;
        ratePercent = Math.max(-15, Math.min(5, ratePercent));
        
        // Pitch variation: questions rise, exclamations slightly up
        let pitchHz = gender === 'male' ? -2 : 2;
        pitchHz += pitchJitter;
        if (isQuestion) pitchHz += 4;
        if (isExclamation) pitchHz += 2;
        pitchHz = Math.max(-10, Math.min(10, pitchHz));
        
        const normSentence = sentence.toLowerCase().replace(/[^a-z0-9]/g, '');
        if (gender === 'female' && staticReactionsMap.has(normSentence)) {
            const clipBuf = staticReactionBuffers.get(staticReactionsMap.get(normSentence));
            if (clipBuf && clipBuf.length > 100) return clipBuf;
        }
        const sentenceHash = crypto.createHash('sha256').update(sentence).digest('hex');
        const sentenceCacheKey = `edge_sent:${voice}:${ratePercent}:${pitchHz}:${sentenceHash}`;
        const cachedSent = ttsAudioCache.get(sentenceCacheKey);
        if (cachedSent?.audio && cachedSent.audio.length > 100) {
            ttsAudioCache.delete(sentenceCacheKey);
            ttsAudioCache.set(sentenceCacheKey, cachedSent);
            return cachedSent.audio;
        }

        const tts = new EdgeTTS({
            voice,
            lang: 'en-US',
            rate: `${ratePercent >= 0 ? '+' : ''}${ratePercent}%`,
            pitch: `${pitchHz >= 0 ? '+' : ''}${pitchHz}Hz`,
            outputFormat: edgeOutputFormat
        });
        
        const buf = await synthesizeEdgeToBuffer(tts, sentence);
        if (buf && buf.length > 100) {
            setTtsCacheEntry(sentenceCacheKey, { audio: buf, contentType: 'audio/mpeg', provider: 'edge', voice });
            return buf;
        }
        return null;
    });

    const results = await Promise.all(synthesisPromises);
    const buffers = results.filter(Boolean);
    
    if (buffers.length === 0) throw new Error('Edge TTS returned empty audio');
    
    // Combine MP3 segments (MP3 frames are self-contained, safe to concatenate)
    const combined = Buffer.concat(buffers);
    return { audio: combined, contentType: 'audio/mpeg', provider: 'edge', voice };
}

function getOrpheusDirection(sentence, persona = 'friendly') {
    const trimmed = sentence.trim();
    const isQuestion = trimmed.endsWith('?');
    const isEncouraging = /^(great|good|nice|thank|thanks|excellent|well done|i see|interesting|understood|awesome|right|alright)/i.test(trimmed);
    const isThoughtful = /^(let's|now|consider|imagine|suppose|how would|what if|walk me through|can you explain|could you tell)/i.test(trimmed);

    if (isEncouraging) return '[encouraging] ';
    if (isQuestion) return '[curious] ';
    if (isThoughtful) return '[thoughtful] ';

    switch (persona) {
        case 'analytical':
        case 'formal':
            return '[thoughtful] ';
        case 'casual':
            return '[conversational] ';
        case 'friendly':
        default:
            return '[warm] ';
    }
}

async function groqOrpheusTTS(text, persona, gender = 'female') {
    const genderDict  = GROQ_VOICES[gender] || GROQ_VOICES.female;
    const voice       = genderDict[persona] || genderDict.default;

    // Split into sentences for per-sentence prosody and natural inflection changes
    const rawSentences = text
        .split(/(?<=[.!?])\s+/)
        .map(s => s.trim())
        .filter(Boolean);

    // If single long block without punctuation, fallback to chunkText
    const segments = rawSentences.length > 0
        ? rawSentences.flatMap(s => (s.length > 180 ? chunkText(s, 180) : [s]))
        : chunkText(text, 180);

    const GROQ_TTS_TIMEOUT_MS = 10_000; // 10s max per chunk
    
    // Fetch chunks concurrently with intelligent emotional direction
    const chunkPromises = segments.map(async (segment) => {
        if (!segment.trim()) return null;
        const direction = getOrpheusDirection(segment, persona);
        try {
            const response = await groq.audio.speech.create({
                model:           'canopylabs/orpheus-v1-english',
                input:           direction + segment,
                voice,
                response_format: 'wav',
            }, { timeout: GROQ_TTS_TIMEOUT_MS });
            const buf = Buffer.from(await response.arrayBuffer());
            return buf.length > 100 ? buf : null;
        } catch (err) {
            const errMsg = err && err.message ? err.message : String(err);
            console.warn('[Orpheus] Chunk error:', errMsg);
            throw err;
        }
    });

    const results = await Promise.all(chunkPromises);
    const buffers = results.filter(Boolean);

    if (buffers.length === 0) throw new Error('Orpheus returned empty audio');
    return { audio: combineWavContent(buffers), contentType: 'audio/wav', provider: 'groq-orpheus', voice };
}

// ── Kokoro TTS — local ONNX model, zero cost, CPU-only ──
async function kokoroTTS(text, persona, gender = 'female') {
    const tts = await getKokoroTTS();
    if (!tts) return null;

    const genderDict = KOKORO_VOICES[gender] || KOKORO_VOICES.female;
    const voice      = genderDict[persona]   || genderDict.default;

    const t0 = Date.now();
    
    try {
        // Natural speed (1.0) — no rushing, let the voice breathe
        const audio = await tts.generate(text, { voice, speed: 1.0 });
        const latency = Date.now() - t0;

        const wavBuffer = Buffer.from(audio.toWav());
        if (wavBuffer.length < 100) throw new Error('Kokoro returned empty audio');

        logger.info('Kokoro TTS audio generated', { durationSec: Number((audio.audio.length / audio.sampling_rate).toFixed(1)), latencyMs: latency, voice, chars: text.length });
        return { audio: trimWavSilence(wavBuffer), contentType: 'audio/wav', provider: 'kokoro', voice };
    } catch (err) {
        console.warn('[Kokoro] Generation failed:', err.message?.substring(0, 120));
        return null; // Fall through to next provider
    }
}

// ── Google Translate TTS — REMOVED ──
// Google Translate TTS was unreliable (scraping-based, breaks frequently).
// Multilingual TTS should use browser speechSynthesis on the client side.


// ── Deepgram STT — REMOVED ──
// STT is now 100% client-side via Web Speech API.
// Deepgram API calls have been removed to achieve zero recurring cost.


async function _groqWhisperSTT(_filePath, options = {}) {
    const safeFilePath = resolveSafeAudioPath(_filePath);
    const resolvedOptions = typeof options === 'string' ? { prompt: options } : (options || {});
    const isFeatureEnabled = process.env.FEATURE_STT_CORRECTION !== 'false' &&
                            process.env.FEATURE_STT_CORRECTION !== '0' &&
                            process.env.FEATURE_AI_INTERVIEW_STT_CORRECTION !== 'false';
    const prompt = resolvedOptions.prompt || (isFeatureEnabled ? WHISPER_DOMAIN_VOCABULARY_PROMPT : null);

    const GROQ_WHISPER_TIMEOUT_MS = 15_000; // 15s max for Whisper STT
    const requestParams = {
        model:           'whisper-large-v3-turbo',
        file:            fs.createReadStream(safeFilePath),
        response_format: 'json',
        language:        'en',
        temperature:     0,
    };

    if (prompt && typeof prompt === 'string' && prompt.trim()) {
        requestParams.prompt = prompt.trim();
    }

    const transcription = await groq.audio.transcriptions.create(requestParams, { timeout: GROQ_WHISPER_TIMEOUT_MS });

    return {
        text:     transcription.text || '',
        language: transcription.language || 'en',
        provider: 'groq-whisper',
    };
}

/**
 * Preload Kokoro TTS model at startup (fire-and-forget).
 * Eliminates the ~2s cold-start penalty on the first TTS request.
 * Safe to call multiple times — subsequent calls are no-ops.
 */
async function preloadKokoroTTS() {
    if (process.env.ENABLE_KOKORO_PRELOAD === 'false' || !getTtsProviderOrder().includes('kokoro')) {
        logger.info('Kokoro preload skipped (disabled for low-RAM host)');
        return;
    }
    try {
        const instance = await getKokoroTTS();
        if (instance) {
            logger.info('Kokoro preloaded at startup');
        } else {
            console.warn('[Kokoro] Preload skipped — model unavailable, will use fallback providers');
        }
    } catch (err) {
        console.warn('[Kokoro] Preload failed (non-fatal):', err.message?.substring(0, 120));
    }
}

// Expose Groq client for reuse by voice routes (avoids duplicate SDK instances)
export { groq as groqClient };

export default {
    textToSpeech,
    streamTextToSpeech,
    speechToText,
    getAvailableProviders,
    preloadKokoroTTS,
    getProviderStats: () => providerStats, // Expose stats for monitoring
};
