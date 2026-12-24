/**
 * voicePlaybackUtils.js
 *
 * Pure helpers & playback primitives extracted from useVoiceAI.js:
 *  - transcription error mapping
 *  - adaptive silence & auto-submit timing helpers
 *  - TTS content-type / fallback detection
 *  - browser speechSynthesis fallback & blob audio playback
 */

export const MIN_ANSWER_LENGTH = 2;
export const SILENCE_AFTER_SPEECH_MAX_MS = 6_000;
export const SILENCE_SHORT = 7000;
export const SILENCE_MEDIUM = 6000;
export const SILENCE_LONG = 5000;
export const INTERRUPT_LEVEL = 0.08;
export const TTS_PLAYBACK_GUARD_MS = 30000;

export async function transcriptionHttpError(response) {
  const messages = {
    400: "The recording could not be uploaded. Please record again.",
    401: "Your session has expired. Sign in again, then retry the saved recording.",
    403: "Voice transcription is not available for this account.",
    413: "The recording is too large. Try a shorter answer.",
    429: "Voice transcription is temporarily rate limited. Wait a moment, then retry.",
    500: "The transcription service encountered an error. Retry the saved recording.",
    502: "The transcription service is temporarily unavailable. Retry the saved recording.",
    503: "The transcription service is temporarily unavailable. Retry the saved recording.",
    504: "Transcription took too long. Retry the saved recording.",
  };
  return new Error(
    messages[response.status] ||
      `Transcription request failed (HTTP ${response.status}). Retry the saved recording.`,
  );
}

export function transcriptionNetworkError(error) {
  if (error?.name === "AbortError") {
    return "Transcription timed out. Your recording is kept in this session; retry it or record your answer again.";
  }
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return "You're offline. Your recording is kept in this session; reconnect and retry transcription.";
  }
  if (error instanceof TypeError) {
    return "Couldn't reach the transcription service. Check your connection and that the server is running, then retry the saved recording.";
  }
  return error?.message || "Transcription failed. Your recording is kept in this session; retry or record your answer again.";
}

export function withSavedRecordingMessage(message) {
  return message.includes("recording is kept")
    ? message
    : `${message} Your recording is kept in this session.`;
}

export function getAdaptiveSilenceMs(textLength, text = "") {
  const trimmed = typeof text === "string" ? text.trim() : "";
  if (trimmed) {
    if (
      /[.!?]$/.test(trimmed) ||
      /(?:that's all|that is all|i'm done|i am done|that's it|my approach|concludes my answer|done)$/i.test(
        trimmed,
      )
    ) {
      return 4000;
    }
    if (
      /\b(?:and|so|because|like|which|but|or|then|also|specifically|for example|for instance)\s*$/i.test(
        trimmed,
      )
    ) {
      return 7000;
    }
    if (textLength >= 120) {
      return 5000;
    }
  }

  if (textLength < 50) return SILENCE_SHORT;
  if (textLength < 200) return SILENCE_MEDIUM;
  return SILENCE_LONG;
}

export function getPostSpeechAutoSubmitMs(textLength, text = "") {
  return Math.min(
    getAdaptiveSilenceMs(textLength, text),
    SILENCE_AFTER_SPEECH_MAX_MS,
  );
}

export function shouldAutoSubmitAnswer({
  transcriptLength = 0,
  inputLevel = 0,
  utteranceEnded = false,
  minTranscriptLength = MIN_ANSWER_LENGTH,
  interruptLevel = INTERRUPT_LEVEL,
} = {}) {
  if (!utteranceEnded) return false;
  if (Number(transcriptLength) < Number(minTranscriptLength)) return false;
  return Number(inputLevel) < Number(interruptLevel);
}

export function isAudioContentType(contentType = "") {
  return /^audio\//i.test(String(contentType).trim());
}

export function shouldTreatTtsResponseAsFallback({
  contentType = "",
  blobSize = 0,
} = {}) {
  return !isAudioContentType(contentType) || Number(blobSize) < 100;
}

export function playBrowserSpeechFallback(
  text,
  { voice, controller, guardMs, onStartCb, prosody } = {},
) {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || controller?.signal.aborted) {
    return Promise.resolve();
  }

  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length === 0) return Promise.resolve();

  return new Promise((resolve) => {
    let guardTimer = null;
    let settled = false;
    let currentIdx = 0;
    let startFired = false;

    const settle = () => {
      if (settled) return;
      settled = true;
      if (guardTimer) clearTimeout(guardTimer);
      controller?.signal.removeEventListener("abort", abort);
      resolve();
    };

    const abort = () => {
      window.speechSynthesis.cancel();
      settle();
    };

    if (controller?.signal) {
      controller.signal.addEventListener("abort", abort, { once: true });
    }

    guardTimer = setTimeout(() => {
      window.speechSynthesis.cancel();
      settle();
    }, guardMs || TTS_PLAYBACK_GUARD_MS);

    const getInterSentencePause = (sentence) => {
      const trimmed = sentence.trim();
      if (trimmed.endsWith("?")) return 280 + Math.floor(Math.random() * 150);
      if (trimmed.endsWith("!")) return 200 + Math.floor(Math.random() * 120);
      if (trimmed.endsWith("...")) return 350 + Math.floor(Math.random() * 200);
      return 200 + Math.floor(Math.random() * 180);
    };

    const speakNext = () => {
      if (settled || currentIdx >= sentences.length) {
        settle();
        return;
      }

      const sentence = sentences[currentIdx];
      const utter = new SpeechSynthesisUtterance(sentence);
      if (voice) utter.voice = voice;

      utter.rate = prosody && typeof prosody.rate === "number" ? prosody.rate : 1.05;
      utter.pitch = prosody && typeof prosody.pitch === "number" ? prosody.pitch : 1.0;
      utter.volume = 1.0;

      utter.onstart = () => {
        if (!settled && !startFired) {
          startFired = true;
          onStartCb?.();
        }
      };

      utter.onend = () => {
        currentIdx++;
        if (currentIdx < sentences.length) {
          setTimeout(speakNext, getInterSentencePause(sentence));
        } else {
          settle();
        }
      };
      utter.onerror = () => {
        currentIdx++;
        if (currentIdx < sentences.length) {
          speakNext();
        } else {
          settle();
        }
      };

      window.speechSynthesis.speak(utter);
    };

    speakNext();
  });
}

export function playBlobAudio(blob, { onStart, signal } = {}) {
  if (!blob) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    let settled = false;
    let timer;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", cleanup);
      try {
        audio.pause();
      } catch {
        /* empty */
      }
      URL.revokeObjectURL(url);
      resolve();
    };

    audio.onended = cleanup;
    audio.onerror = cleanup;
    if (signal) {
      signal.addEventListener("abort", cleanup, { once: true });
    }

    timer = setTimeout(cleanup, TTS_PLAYBACK_GUARD_MS);

    audio
      .play()
      .then(() => {
        if (!settled) onStart?.();
      })
      .catch(() => {
        clearTimeout(timer);
        cleanup();
      });
  });
}
