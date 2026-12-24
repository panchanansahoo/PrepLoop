import { describe, it, expect } from "vitest";
import {
  getAdaptiveSilenceMs,
  getPostSpeechAutoSubmitMs,
  shouldAutoSubmitAnswer,
  isAudioContentType,
  shouldTreatTtsResponseAsFallback,
  transcriptionHttpError,
  withSavedRecordingMessage,
} from "./voicePlaybackUtils";

describe("voicePlaybackUtils", () => {
  it("computes adaptive silence thresholds accurately", () => {
    expect(getAdaptiveSilenceMs(40, "That is all.")).toBe(4000);
    expect(getAdaptiveSilenceMs(60, "I chose Redis because")).toBe(7000);
    expect(getAdaptiveSilenceMs(150, "A long answer without trailing connector")).toBe(5000);
    expect(getPostSpeechAutoSubmitMs(60, "I chose Redis because")).toBe(6000);
  });

  it("checks auto-submit gating and audio content fallback rules", () => {
    expect(shouldAutoSubmitAnswer({ utteranceEnded: true, transcriptLength: 10, inputLevel: 0.01 })).toBe(true);
    expect(shouldAutoSubmitAnswer({ utteranceEnded: true, transcriptLength: 10, inputLevel: 0.2 })).toBe(false);
    expect(isAudioContentType("audio/mpeg")).toBe(true);
    expect(isAudioContentType("application/json")).toBe(false);
    expect(shouldTreatTtsResponseAsFallback({ contentType: "audio/mpeg", blobSize: 500 })).toBe(false);
    expect(shouldTreatTtsResponseAsFallback({ contentType: "audio/mpeg", blobSize: 20 })).toBe(true);
  });

  it("maps HTTP errors and preserves saved recording hint once", async () => {
    const err = await transcriptionHttpError({ status: 429 });
    expect(err.message).toMatch(/rate limited/i);
    expect(withSavedRecordingMessage("Oops.")).toBe("Oops. Your recording is kept in this session.");
    expect(withSavedRecordingMessage("Oops. Your recording is kept in this session.")).toBe(
      "Oops. Your recording is kept in this session.",
    );
  });
});
