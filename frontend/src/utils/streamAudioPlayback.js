/**
 * Progressive MSE audio streaming playback for chunked MP3 TTS responses.
 * Starts audio playback from the first received chunk instead of waiting
 * for the entire MP3 body to finish downloading.
 */

export function canUseProgressiveMse(response) {
  if (!response || !response.body || typeof response.body.getReader !== "function") {
    return false;
  }
  const streamed = (response.headers?.get("x-tts-streamed") || "").toLowerCase() === "true";
  if (!streamed) return false;

  const contentType = (response.headers?.get("content-type") || "").toLowerCase();
  if (!contentType.includes("mpeg") && !contentType.includes("mp3")) return false;

  if (typeof window === "undefined" || typeof window.MediaSource === "undefined") {
    return false;
  }
  return Boolean(window.MediaSource.isTypeSupported?.("audio/mpeg"));
}

function waitForEvent(target, eventName) {
  return new Promise((resolve) => {
    target.addEventListener(eventName, resolve, { once: true });
  });
}

export async function playProgressiveAudioStream({
  response,
  audioEl,
  signal,
  onStart,
  guardMs = 30_000,
}) {
  const mediaSource = new window.MediaSource();
  const objectUrl = URL.createObjectURL(mediaSource);
  const reader = response.body.getReader();

  let started = false;
  let bytes = 0;
  let finished = false;
  let guardTimer = null;

  const cleanup = () => {
    if (guardTimer) {
      clearTimeout(guardTimer);
      guardTimer = null;
    }
    try {
      URL.revokeObjectURL(objectUrl);
    } catch { /* no-op */ }
  };

  try {
    audioEl.src = objectUrl;
    audioEl.volume = 0.2;

    const sourceOpenPromise = waitForEvent(mediaSource, "sourceopen");
    await Promise.race([
      sourceOpenPromise,
      new Promise((_, reject) => {
        if (signal?.aborted) reject(new DOMException("Aborted", "AbortError"));
        signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
      }),
    ]);

    if (signal?.aborted || mediaSource.readyState !== "open") {
      try { await reader.cancel(); } catch { /* no-op */ }
      return { played: false, bytes: 0 };
    }

    const sourceBuffer = mediaSource.addSourceBuffer("audio/mpeg");
    try {
      sourceBuffer.mode = "sequence";
    } catch { /* some browsers keep default segments mode */ }

    const playbackEnded = new Promise((resolve) => {
      const settle = () => {
        if (finished) return;
        finished = true;
        resolve();
      };
      audioEl.onended = settle;
      audioEl.onerror = settle;
      signal?.addEventListener("abort", settle, { once: true });
      guardTimer = setTimeout(() => {
        try { audioEl.pause(); } catch { /* no-op */ }
        settle();
      }, guardMs);
    });

    while (!signal?.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      if (sourceBuffer.updating) {
        await waitForEvent(sourceBuffer, "updateend");
      }
      if (signal?.aborted || mediaSource.readyState !== "open") break;

      const appendDone = waitForEvent(sourceBuffer, "updateend");
      sourceBuffer.appendBuffer(value);
      await appendDone;
      bytes += value.byteLength;

      if (!started && !signal?.aborted) {
        await audioEl.play();
        started = true;
        setTimeout(() => {
          if (audioEl) audioEl.volume = 1.0;
        }, 50);
        onStart?.();
      }
    }

    if (mediaSource.readyState === "open") {
      if (sourceBuffer.updating) {
        await waitForEvent(sourceBuffer, "updateend");
      }
      try {
        mediaSource.endOfStream();
      } catch { /* no-op */ }
    }

    if (!started || bytes === 0) {
      return { played: false, bytes };
    }

    await playbackEnded;
    return { played: true, bytes };
  } catch (err) {
    try { await reader.cancel(); } catch { /* no-op */ }
    if (!started) {
      return { played: false, bytes, error: err };
    }
    return { played: true, bytes, error: err };
  } finally {
    cleanup();
  }
}
