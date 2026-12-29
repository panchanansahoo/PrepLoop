import { describe, it, expect } from "vitest";
import { buildInterviewSessionError } from "./interviewSessionError";

describe("buildInterviewSessionError", () => {
  it("returns null when healthy", () => {
    expect(buildInterviewSessionError({ isOnline: true, phase: "interview", voiceState: "idle" })).toBeNull();
  });

  it("handles offline network error with and without pending submission", () => {
    const err = buildInterviewSessionError({ isOnline: false, isVoiceOnly: false, phase: "interview", hasPendingSubmission: false });
    expect(err.type).toBe("network");
    expect(err.fallbackType).toBe("switch_typed");

    const pending = buildInterviewSessionError({ isOnline: false, isVoiceOnly: false, phase: "interview", hasPendingSubmission: true });
    expect(pending.fallbackType).toBeNull();
    expect(pending.message).toMatch(/answer is saved/i);
  });

  it("suppresses typed fallback in voice-only mode for mic denial", () => {
    const err = buildInterviewSessionError({
      isOnline: true,
      isVoiceOnly: true,
      phase: "interview",
      voiceState: "error",
      voiceErrorCode: "not-allowed",
    });
    expect(err.type).toBe("mic_permission");
    expect(err.fallbackType).toBeNull();
  });

  it("prioritizes saved-audio retry on transcription failure", () => {
    const err = buildInterviewSessionError({
      isOnline: true,
      isVoiceOnly: false,
      phase: "interview",
      voiceState: "error",
      voiceErrorCode: "transcription-failed",
      hasPendingTranscription: true,
    });
    expect(err.actionType).toBe("retry_transcription");
    expect(err.secondaryActionType).toBe("retry_mic");
  });

  it("surfaces question-set errors cleanly", () => {
    const err = buildInterviewSessionError({
      isOnline: true,
      phase: "lobby",
      questionSetAccessError: "Invalid passcode",
    });
    expect(err).toMatchObject({ type: "question_set_error", actionType: "reset_lobby", canRetry: false });
  });
});
