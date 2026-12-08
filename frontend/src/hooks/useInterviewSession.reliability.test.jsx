/* @vitest-environment jsdom */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useAuth } from "../context/AuthContext";
import { useVoiceAI } from "./useVoiceAI";
import useInterviewSession from "./useInterviewSession";

const { mockVoiceAI } = vi.hoisted(() => ({
  mockVoiceAI: {
    state: "idle",
    transcript: "",
    interimText: "",
    finalTranscript: "",
    errorMessage: null,
    errorCode: null,
    resetError: vi.fn(),
    interruptDetected: false,
    connectionMode: "browser",
    connectionHealth: "good",
    silenceCountdown: 0,
    voiceState: "idle",
    micWarning: null,
    isThinking: false,
    isSubmitting: false,
    start: vi.fn(),
    stop: vi.fn(),
    submitAnswer: vi.fn(),
    closeAnswerResumeWindow: vi.fn(),
    retryTranscription: vi.fn(),
    hasPendingTranscription: false,
    interrupt: vi.fn(),
    bargeIn: vi.fn(),
    speak: vi.fn(() => Promise.resolve()),
    speakGaplessSequence: vi.fn(() => Promise.resolve()),
    playImmediateBackchannel: vi.fn(),
    stopImmediateBackchannel: vi.fn(),
    waitForBackchannel: vi.fn(() => Promise.resolve()),
    resetVoicePinning: vi.fn(),
    prefetch: vi.fn(() => Promise.resolve()),
    cleanup: vi.fn(),
    getAnalytics: vi.fn(() => ({})),
    inputBars: [0, 0, 0, 0, 0, 0, 0, 0],
    outputBars: [0, 0, 0, 0, 0, 0, 0, 0],
    inputLevel: 0,
    outputLevel: 0,
    inputActive: false,
    outputActive: false,
    audioRef: { current: null },
    streamRef: { current: null },
  },
}));

const memoryStorage = (() => {
  let store = {};
  return {
    clear: () => { store = {}; },
    getItem: (k) => store[k] ?? null,
    removeItem: (k) => { delete store[k]; },
    setItem: (k, v) => { store[k] = String(v); },
  };
})();

Object.defineProperty(globalThis, "localStorage", { value: memoryStorage, configurable: true });
Object.defineProperty(globalThis, "sessionStorage", { value: memoryStorage, configurable: true });

vi.mock("../context/AuthContext", () => ({
  useAuth: vi.fn(),
}));

vi.mock("./useVoiceAI", () => ({
  useVoiceAI: vi.fn(() => mockVoiceAI),
}));

vi.mock("./useInterviewIntelligence", () => ({
  default: vi.fn(() => ({
    ingestTranscript: vi.fn(),
    ingestAudioConfidence: vi.fn(),
    analyzeAnswer: vi.fn(() => Promise.resolve()),
    totalFillers: 0,
    confidenceScore: 75,
  })),
}));

vi.mock("../pages/aiInterviewTiming", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getThinkingDelayMs: vi.fn(() => 0),
    getInterviewerReaction: vi.fn(() => ({ emoji: "", text: "" })),
    getSilencePrompt: vi.fn(() => ""),
    getQuestionTimeLimit: vi.fn(() => 120),
  };
});

describe("useInterviewSession reliability & voice recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    memoryStorage.clear();
    Object.assign(mockVoiceAI, {
      state: "idle",
      transcript: "",
      interimText: "",
      finalTranscript: "",
      errorMessage: null,
      errorCode: null,
      hasPendingTranscription: false,
      start: vi.fn(),
      stop: vi.fn(),
      resetError: vi.fn(),
      retryTranscription: vi.fn(),
    });
    useVoiceAI.mockImplementation(() => mockVoiceAI);
    useAuth.mockReturnValue({
      user: { id: "user-1", fullName: "Test User" },
      loading: false,
      getAuthHeaders: () => ({ Authorization: "Bearer test" }),
    });
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
    globalThis.speechSynthesis = { cancel: vi.fn(), speak: vi.fn() };
  });

  afterEach(() => {
    Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  });

  it("ties out-of-order evaluations by turnId, keeps valid 0 scores, and saves history accurately", async () => {
    let resolveTurn1;
    let resolveTurn2;
    let evalCallCount = 0;

    globalThis.fetch = vi.fn((url) => {
      if (String(url).includes("/fast-reply")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            answerType: "strong_complete",
            nextAction: "next_question",
            topicFollowUpCount: 0,
            microReaction: "Got it.",
            followUpQuestion: "Compare caching and database replication.",
          }),
        });
      }
      if (String(url).includes("/evaluate-turn")) {
        evalCallCount += 1;
        if (evalCallCount === 1) {
          return new Promise((res) => { resolveTurn1 = res; });
        }
        return new Promise((res) => { resolveTurn2 = res; });
      }
      if (String(url).includes("/evaluate")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            overallScore: 0,
            categoryScores: { technicalSkills: 0, communication: 0, problemSolving: 0, cultureFit: 0 },
            questionBreakdown: [
              { questionNumber: 1, turnId: 1, question: "Q1", score: 0, status: "scored" },
              { questionNumber: 2, turnId: 2, question: "Q2", score: 90, status: "scored" },
            ],
            summary: "Summary",
          }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ success: true }) });
    });

    const { result } = renderHook(() => useInterviewSession());
    act(() => {
      result.current.actions.setPhase("interview");
      result.current.actions.setQuestionIndex(1);
      result.current.actions.setCurrentQuestion("What is ACID in databases?");
    });

    await act(async () => {
      await result.current.actions.sendAnswer(false, "First full answer about transactions.");
    });
    await act(async () => {
      await result.current.actions.sendAnswer(false, "Second full answer about caching and replication.");
    });

    // Resolve turn 2 BEFORE turn 1 (out of order) and give turn 1 a valid 0 score
    await act(async () => {
      resolveTurn2({
        ok: true,
        json: () => Promise.resolve({ turnId: 2, score: 90, feedback: "Turn 2 great trade-offs" }),
      });
      await Promise.resolve();
    });
    await act(async () => {
      resolveTurn1({
        ok: true,
        json: () => Promise.resolve({ turnId: 1, score: 0, feedback: "Turn 1 valid zero score" }),
      });
      await Promise.resolve();
    });

    const feedbackMsgs = result.current.state.conversation.filter((m) => m.role === "feedback");
    const turn1Feedback = feedbackMsgs.find((m) => m.turnId === 1);
    const turn2Feedback = feedbackMsgs.find((m) => m.turnId === 2);
    expect(turn1Feedback?.score).toBe(0);
    expect(turn2Feedback?.score).toBe(90);

    await act(async () => {
      result.current.actions.endInterview();
    });
    await act(async () => {
      await result.current.actions.retryAnalysis();
    });

    expect(result.current.state.analysisResult.overallScore).toBe(0);
    expect(result.current.state.analysisResult.perQuestionBreakdown[0].scoreEstimate).toBe(0);
  });

  it("bounds pending evaluations so a never-returning eval still opens the report as not_scored", async () => {
    globalThis.fetch = vi.fn((url) => {
      if (String(url).includes("/fast-reply")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            answerType: "partial",
            nextAction: "next_question",
            topicFollowUpCount: 0,
            followUpQuestion: "Next question?",
          }),
        });
      }
      if (String(url).includes("/evaluate-turn")) {
        return new Promise(() => {}); // Never resolves!
      }
      if (String(url).includes("/evaluate")) {
        return Promise.reject(new Error("Offline evaluate"));
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    });

    const { result } = renderHook(() => useInterviewSession({ evalFlushTimeoutMs: 40 }));
    act(() => {
      result.current.actions.setPhase("interview");
      result.current.actions.setQuestionIndex(1);
      result.current.actions.setCurrentQuestion("Explain consistent hashing.");
    });

    await act(async () => {
      await result.current.actions.sendAnswer(false, "It maps keys onto a ring so rebalancing moves few keys.");
    });

    await act(async () => {
      result.current.actions.endInterview();
    });
    await act(async () => {
      await result.current.actions.retryAnalysis();
    });

    expect(result.current.state.analysisLoading).toBe(false);
    expect(result.current.state.analysisResult).toBeDefined();
    expect(result.current.state.analysisResult.overallScore).toBeNull();
    const timedOutFeedback = result.current.state.conversation.find((m) => m.role === "feedback" && m.status === "not_scored");
    expect(timedOutFeedback).toBeDefined();
    expect(timedOutFeedback.isUnscored).toBe(true);
  });

  it("handles mic denial differently for practice vs voice-only mode, and preserves saved audio on failed transcription", () => {
    mockVoiceAI.state = "error";
    mockVoiceAI.errorCode = "not-allowed";
    mockVoiceAI.errorMessage = "Mic denied";

    const practiceHook = renderHook(() => useInterviewSession());
    act(() => { practiceHook.result.current.actions.setPhase("interview"); });
    expect(practiceHook.result.current.state.sessionError.fallbackType).toBe("switch_typed");

    const voiceOnlyHook = renderHook(() => useInterviewSession({ questionSetCode: "SET-999" }));
    act(() => { voiceOnlyHook.result.current.actions.setPhase("interview"); });
    expect(voiceOnlyHook.result.current.state.isVoiceOnly).toBe(true);
    expect(voiceOnlyHook.result.current.state.sessionError.fallbackType).toBeNull();

    // switch_typed is blocked in voice-only assessment
    act(() => {
      voiceOnlyHook.result.current.actions.handleSessionErrorAction("switch_typed");
    });
    expect(voiceOnlyHook.result.current.state.answerReview).toBe(false);

    // Failed transcription keeps saved audio and offers retry_transcription without calling start()
    mockVoiceAI.errorCode = "transcription-failed";
    mockVoiceAI.hasPendingTranscription = true;
    const txHook = renderHook(() => useInterviewSession({ questionSetCode: "SET-999" }));
    act(() => { txHook.result.current.actions.setPhase("interview"); });
    expect(txHook.result.current.state.sessionError.actionType).toBe("retry_transcription");
    expect(txHook.result.current.state.sessionError.fallbackType).toBeNull();
    act(() => {
      txHook.result.current.actions.reconnectSession();
    });
    expect(mockVoiceAI.start).not.toHaveBeenCalled();
  });

  it("records answer exactly once when connection drops immediately after submission and resumes on reconnect", async () => {
    let online = false;
    Object.defineProperty(navigator, "onLine", { get: () => online, configurable: true });

    globalThis.fetch = vi.fn((url) => {
      if (String(url).includes("/fast-reply")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            answerType: "strong_complete",
            nextAction: "next_question",
            topicFollowUpCount: 0,
            followUpQuestion: "What about read replicas?",
          }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ turnId: 1, score: 85, feedback: "Good" }) });
    });

    const { result } = renderHook(() => useInterviewSession());
    act(() => {
      result.current.actions.setPhase("interview");
      result.current.actions.setQuestionIndex(1);
      result.current.actions.setCurrentQuestion("How do you shard a database?");
    });

    await act(async () => {
      await result.current.actions.sendAnswer(false, "Partition by user id hash and keep a routing directory.");
    });

    // Recorded once, still on same question waiting to reconnect
    expect(result.current.state.conversation.filter((m) => m.role === "candidate")).toHaveLength(1);
    expect(result.current.state.questionIndex).toBe(1);
    expect(result.current.state.hasPendingSubmission).toBe(true);

    // Reconnect while back online
    online = true;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      result.current.actions.reconnectSession();
    });

    await waitFor(() => {
      expect(result.current.state.questionIndex).toBe(2);
    });
    expect(result.current.state.conversation.filter((m) => m.role === "candidate")).toHaveLength(1);
    expect(result.current.state.currentQuestion).toBe("What about read replicas?");
  });

  it("keeps questionIndex in sync with follow_up decisions across fast-reply success and fallback failure", async () => {
    globalThis.fetch = vi.fn((url) => {
      if (String(url).includes("/fast-reply")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            answerType: "partial",
            nextAction: "follow_up",
            topicFollowUpCount: 1,
            followUpQuestion: "You mentioned Redis — what happens on a cache miss storm?",
          }),
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ turnId: 1, score: 65, feedback: "Needs depth" }) });
    });

    const normalHook = renderHook(() => useInterviewSession());
    act(() => {
      normalHook.result.current.actions.setPhase("interview");
      normalHook.result.current.actions.setQuestionIndex(1);
      normalHook.result.current.actions.setCurrentQuestion("How do you speed up slow queries?");
    });
    await act(async () => {
      await normalHook.result.current.actions.sendAnswer(false, "I would add a Redis cache in front.");
    });
    expect(normalHook.result.current.state.questionIndex).toBe(1);

    // Fallback when fast-reply AND follow-up both fail
    globalThis.fetch = vi.fn().mockRejectedValue(new Error("Gateway 502"));
    const fallbackHook = renderHook(() => useInterviewSession());
    act(() => {
      fallbackHook.result.current.actions.setPhase("interview");
      fallbackHook.result.current.actions.setQuestionIndex(1);
      fallbackHook.result.current.actions.setCurrentQuestion("How do you speed up slow queries?");
    });
    await act(async () => {
      await fallbackHook.result.current.actions.sendAnswer(false, "I would add a Redis cache in front.");
    });
    expect(fallbackHook.result.current.state.questionIndex).toBe(1);
  });

  it("carries targeted practice skill from results back into the next round", async () => {
    const { result } = renderHook(() => useInterviewSession());
    act(() => {
      result.current.actions.startFocusedRound("Explain trade-offs");
    });

    expect(result.current.state.phase).toBe("lobby");
    expect(result.current.state.focusArea).toBe("Explain trade-offs");
  });
});
