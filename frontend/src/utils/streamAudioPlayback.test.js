/* @vitest-environment jsdom */
import { describe, it, expect, vi, afterEach } from "vitest";
import { canUseProgressiveMse } from "./streamAudioPlayback";

function makeResponse({ headers = {}, hasReader = true } = {}) {
  return {
    headers: new Headers(headers),
    body: hasReader ? { getReader: vi.fn() } : null,
  };
}

describe("streamAudioPlayback", () => {
  const originalMediaSource = window.MediaSource;

  afterEach(() => {
    window.MediaSource = originalMediaSource;
  });

  it("returns false when response is not marked X-TTS-Streamed: true", () => {
    window.MediaSource = { isTypeSupported: vi.fn(() => true) };
    expect(canUseProgressiveMse(makeResponse({ headers: { "content-type": "audio/mpeg" } }))).toBe(false);
  });

  it("returns false for non-mpeg content types or missing body reader", () => {
    window.MediaSource = { isTypeSupported: vi.fn(() => true) };
    expect(
      canUseProgressiveMse(makeResponse({ headers: { "x-tts-streamed": "true", "content-type": "audio/wav" } })),
    ).toBe(false);
    expect(
      canUseProgressiveMse(makeResponse({ headers: { "x-tts-streamed": "true", "content-type": "audio/mpeg" }, hasReader: false })),
    ).toBe(false);
  });

  it("returns false when MediaSource is missing or audio/mpeg unsupported", () => {
    window.MediaSource = undefined;
    expect(
      canUseProgressiveMse(makeResponse({ headers: { "x-tts-streamed": "true", "content-type": "audio/mpeg" } })),
    ).toBe(false);

    window.MediaSource = { isTypeSupported: vi.fn(() => false) };
    expect(
      canUseProgressiveMse(makeResponse({ headers: { "x-tts-streamed": "true", "content-type": "audio/mpeg" } })),
    ).toBe(false);
  });

  it("returns true when streamed mpeg response, reader, and MSE support are present", () => {
    window.MediaSource = { isTypeSupported: vi.fn(() => true) };
    expect(
      canUseProgressiveMse(makeResponse({ headers: { "x-tts-streamed": "true", "content-type": "audio/mpeg" } })),
    ).toBe(true);
  });
});
