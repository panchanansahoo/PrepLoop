/**
 * Pure session-error derivation extracted from useInterviewSession.js.
 * Maps network, microphone, transcription, and question-set states into
 * consistent, actionable UI error descriptors.
 */
export function buildInterviewSessionError({
  isOnline,
  isVoiceOnly,
  phase,
  hasPendingSubmission = false,
  voiceState,
  voiceErrorMessage,
  voiceErrorCode,
  hasPendingTranscription = false,
  questionSetAccessError,
  reconnectAttempt = 0,
}) {
  if (!isOnline && phase === "interview") {
    return {
      type: "network",
      title: "Connection Lost",
      message: hasPendingSubmission
        ? "Your network connection dropped right after submitting your answer. Your answer is saved — reconnect to resume on this question."
        : "Your network connection was interrupted. Spoken words, code, and progress are saved in this session.",
      actionText: "Reconnect Now",
      actionType: "reconnect",
      fallbackText: !isVoiceOnly && !hasPendingSubmission ? "Type Your Answers" : null,
      fallbackType: !isVoiceOnly && !hasPendingSubmission ? "switch_typed" : null,
      canRetry: true,
    };
  }

  if (voiceState === "error" || voiceErrorMessage) {
    if (voiceErrorCode === "not-allowed") {
      return {
        type: "mic_permission",
        title: "Microphone Access Denied",
        message: isVoiceOnly
          ? "Microphone access was denied in your browser. Allow microphone access in your browser address bar to continue this voice-only assessment."
          : "Microphone access was denied in your browser. Allow microphone access in your browser address bar, or type your answer instead.",
        actionText: "Retry Microphone",
        actionType: "retry_mic",
        fallbackText: isVoiceOnly ? null : "Type Your Answers",
        fallbackType: isVoiceOnly ? null : "switch_typed",
        canRetry: true,
      };
    }
    if (voiceErrorCode === "not-found") {
      return {
        type: "mic_not_found",
        title: "No Microphone Detected",
        message: isVoiceOnly
          ? "No microphone device was found. Connect a microphone and check again to continue this voice-only assessment."
          : "No microphone device was found. Connect a microphone or continue with typed answers.",
        actionText: "Check Microphone Again",
        actionType: "retry_mic",
        fallbackText: isVoiceOnly ? null : "Type Your Answers",
        fallbackType: isVoiceOnly ? null : "switch_typed",
        canRetry: true,
      };
    }
    if (voiceErrorCode === "not-supported") {
      return {
        type: "unsupported_browser",
        title: "Voice Not Supported",
        message: isVoiceOnly
          ? "Speech recognition is not supported in this browser. Please switch to Chrome or Edge for this voice-only assessment."
          : "Speech recognition is not supported in this browser. Please use Chrome or Edge for voice, or type your answers below.",
        actionText: isVoiceOnly ? null : "Continue with Typed Answers",
        actionType: isVoiceOnly ? null : "switch_typed",
        canRetry: false,
      };
    }
    if (voiceErrorCode === "transcription-failed" || hasPendingTranscription) {
      return {
        type: "transcription_failed",
        title: "Transcription Failed",
        message: voiceErrorMessage || "Could not transcribe your speech. Your saved audio and any captured draft are preserved in this session.",
        actionText: hasPendingTranscription ? "Retry Saved Audio" : "Retry Microphone",
        actionType: hasPendingTranscription ? "retry_transcription" : "retry_mic",
        secondaryActionText: hasPendingTranscription ? "Retry Microphone" : null,
        secondaryActionType: hasPendingTranscription ? "retry_mic" : null,
        fallbackText: isVoiceOnly ? null : "Type Your Answers",
        fallbackType: isVoiceOnly ? null : "switch_typed",
        canRetry: true,
      };
    }
    if (voiceErrorCode === "network" && reconnectAttempt >= 3) {
      return {
        type: "network",
        title: "Connection Lost",
        message: isVoiceOnly
          ? "Unable to reconnect after 3 attempts. Check your network connection and retry this voice-only assessment."
          : "Unable to reconnect after 3 attempts. Check your network connection and retry, or continue with typed answers.",
        actionText: "Retry Connection",
        actionType: "reconnect",
        fallbackText: isVoiceOnly ? null : "Type Your Answers",
        fallbackType: isVoiceOnly ? null : "switch_typed",
        canRetry: true,
      };
    }
    return {
      type: "voice_error",
      title: "Audio Issue",
      message: voiceErrorMessage || "Audio input encountered an issue.",
      actionText: hasPendingTranscription ? "Retry Saved Audio" : "Retry Microphone",
      actionType: hasPendingTranscription ? "retry_transcription" : "retry_mic",
      fallbackText: isVoiceOnly ? null : "Type Your Answers",
      fallbackType: isVoiceOnly ? null : "switch_typed",
      canRetry: true,
    };
  }

  if (questionSetAccessError) {
    return {
      type: "question_set_error",
      title: "Interview Set Error",
      message: questionSetAccessError,
      actionText: "Back to Lobby",
      actionType: "reset_lobby",
      canRetry: false,
    };
  }

  return null;
}
