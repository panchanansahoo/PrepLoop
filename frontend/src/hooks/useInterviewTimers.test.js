/* @vitest-environment jsdom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useInterviewTimers } from "./useInterviewTimers";

describe("useInterviewTimers", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("ticks elapsed only when interview is active and unpaused", () => {
    const { result, rerender } = renderHook(
      (props) => useInterviewTimers(props),
      { initialProps: { phase: "lobby", isPaused: false, candidateTurnActive: false, questionIndex: 0 } },
    );

    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.elapsed).toBe(0);

    rerender({ phase: "interview", isPaused: false, candidateTurnActive: false, questionIndex: 1 });
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.elapsed).toBe(3);
    expect(result.current.questionElapsed).toBe(0);

    rerender({ phase: "interview", isPaused: true, candidateTurnActive: true, questionIndex: 1 });
    act(() => vi.advanceTimersByTime(2000));
    expect(result.current.elapsed).toBe(3);
    expect(result.current.questionElapsed).toBe(0);
  });

  it("ticks questionElapsed only on active candidate turn and resets on questionIndex change", () => {
    const { result, rerender } = renderHook(
      (props) => useInterviewTimers(props),
      { initialProps: { phase: "interview", isPaused: false, candidateTurnActive: true, questionIndex: 1 } },
    );

    act(() => vi.advanceTimersByTime(4000));
    expect(result.current.questionElapsed).toBe(4);
    result.current.countdownWarnedRef.current = true;

    rerender({ phase: "interview", isPaused: false, candidateTurnActive: true, questionIndex: 2 });
    expect(result.current.questionElapsed).toBe(0);
    expect(result.current.countdownWarnedRef.current).toBe(false);
  });

  it("clears all silence timers when clearAllSilenceTimers is called or on unmount", () => {
    const spy = vi.fn();
    const { result, unmount } = renderHook(() =>
      useInterviewTimers({ phase: "interview", isPaused: false, candidateTurnActive: true, questionIndex: 1 }),
    );

    result.current.silenceNudgeTimerRef.current = setTimeout(spy, 5000);
    result.current.silenceCheckInTimerRef.current = setTimeout(spy, 5000);
    result.current.silenceAutoAdvanceTimerRef.current = setTimeout(spy, 5000);
    result.current.proactiveSuggestionTimerRef.current = setTimeout(spy, 5000);
    result.current.silenceStageTimerRef.current = setTimeout(spy, 5000);
    result.current.wrapUpTimerRef.current = setTimeout(spy, 5000);

    act(() => result.current.clearAllSilenceTimers());
    act(() => vi.advanceTimersByTime(10000));
    expect(spy).not.toHaveBeenCalled();

    // Unmount safety
    result.current.silenceNudgeTimerRef.current = setTimeout(spy, 5000);
    unmount();
    act(() => vi.advanceTimersByTime(10000));
    expect(spy).not.toHaveBeenCalled();
  });
});
