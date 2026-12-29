import { useState, useRef, useEffect, useCallback } from "react";

/**
 * Manages interview elapsed clock, per-question active-turn clock,
 * and silence/proactive/wrap-up timeout refs with guaranteed unmount cleanup.
 */
export function useInterviewTimers({
  phase,
  isPaused,
  candidateTurnActive,
  questionIndex,
} = {}) {
  const [elapsed, setElapsed] = useState(0);
  const [questionElapsed, setQuestionElapsed] = useState(0);

  const timerRef = useRef(null);
  const questionTimerRef = useRef(null);
  const countdownWarnedRef = useRef(false);

  // Silence / nudge / check-in / auto-advance / proactive / wrap-up timeout refs
  const silenceNudgeTimerRef = useRef(null);
  const silenceCheckInTimerRef = useRef(null);
  const silenceAutoAdvanceTimerRef = useRef(null);
  const proactiveSuggestionTimerRef = useRef(null);
  const silenceStageTimerRef = useRef(null);
  const wrapUpTimerRef = useRef(null);
  const lastSilencePromptTimeRef = useRef(0);

  const clearAllSilenceTimers = useCallback(() => {
    const refs = [
      proactiveSuggestionTimerRef,
      silenceStageTimerRef,
      silenceNudgeTimerRef,
      silenceCheckInTimerRef,
      silenceAutoAdvanceTimerRef,
      wrapUpTimerRef,
    ];
    for (const ref of refs) {
      if (ref.current) {
        clearTimeout(ref.current);
        ref.current = null;
      }
    }
  }, []);

  const stopIntervalTimers = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (questionTimerRef.current) {
      clearInterval(questionTimerRef.current);
      questionTimerRef.current = null;
    }
  }, []);

  // Total interview clock ticks while interview is active and unpaused
  useEffect(() => {
    if (phase === "interview" && !isPaused) {
      timerRef.current = setInterval(() => {
        setElapsed((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [phase, isPaused]);

  // Per-question clock ticks only during candidate's active speaking/answering turn
  useEffect(() => {
    if (phase === "interview" && !isPaused && candidateTurnActive) {
      questionTimerRef.current = setInterval(() => {
        setQuestionElapsed((prev) => prev + 1);
      }, 1000);
    }
    return () => {
      if (questionTimerRef.current) {
        clearInterval(questionTimerRef.current);
        questionTimerRef.current = null;
      }
    };
  }, [phase, isPaused, candidateTurnActive]);

  // Reset per-question timer and warning flag on question change
  useEffect(() => {
    setQuestionElapsed(0);
    countdownWarnedRef.current = false;
  }, [questionIndex]);

  // Ensure no pending silence timers leak across unmount
  useEffect(() => {
    return () => {
      stopIntervalTimers();
      clearAllSilenceTimers();
    };
  }, [stopIntervalTimers, clearAllSilenceTimers]);

  return {
    elapsed,
    setElapsed,
    questionElapsed,
    setQuestionElapsed,
    timerRef,
    questionTimerRef,
    countdownWarnedRef,
    silenceNudgeTimerRef,
    silenceCheckInTimerRef,
    silenceAutoAdvanceTimerRef,
    proactiveSuggestionTimerRef,
    silenceStageTimerRef,
    wrapUpTimerRef,
    lastSilencePromptTimeRef,
    clearAllSilenceTimers,
    stopIntervalTimers,
  };
}

export default useInterviewTimers;
