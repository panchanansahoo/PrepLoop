import { describe, it, expect, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  useSpeculativeFastReply,
  doesSpeculativeTextMatch,
} from "./useSpeculativeFastReply";

function createBaseProps(overrides = {}) {
  return {
    speculationAllowed: true,
    degradationMode: "normal",
    currentQuestion: "How does a hash map work?",
    questionIndexRef: { current: 1 },
    totalQuestions: 8,
    topicFollowUpCountRef: { current: 1 },
    focusArea: "Explain trade-offs",
    experienceLevel: "experienced",
    code: "const map = new Map();",
    interviewType: "technical",
    stageApiMap: { technical: "Technical" },
    targetCompany: "Acme",
    targetRole: "SWE",
    conversationRef: {
      current: [{ role: "interviewer", content: "Intro question" }],
    },
    conversation: [],
    latestCompletedScoreRef: { current: 80 },
    completedScoresRef: { current: [80] },
    isSendingRef: { current: false },
    speakSequenceCancelledRef: { current: false },
    fetchFn: vi.fn(),
    ...overrides,
  };
}

describe("useSpeculativeFastReply", () => {
  it("matches identical and punctuation-normalized transcripts", () => {
    expect(doesSpeculativeTextMatch("Use a hash map for O(1) lookup.", "use a hash map for O(1) lookup")).toBe(true);
    expect(doesSpeculativeTextMatch("Short", "Different")).toBe(false);
  });

  it("skips prefetch when speculation is disabled or in lite/minimal/waitlist mode", () => {
    const fetchFn = vi.fn();
    for (const mode of ["lite", "minimal", "waitlist"]) {
      const { result } = renderHook(() =>
        useSpeculativeFastReply(createBaseProps({ degradationMode: mode, fetchFn })),
      );
      act(() => {
        result.current.handleSpeculativeCandidateAnswer("A sufficiently long candidate answer here.");
      });
    }
    const { result } = renderHook(() =>
      useSpeculativeFastReply(createBaseProps({ speculationAllowed: false, fetchFn })),
    );
    act(() => {
      result.current.handleSpeculativeCandidateAnswer("A sufficiently long candidate answer here.");
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("sends full context payload and consumes completed cache without incrementing discards", async () => {
    const reply = { followUpQuestion: "What about collisions?" };
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => reply,
    });
    const { result } = renderHook(() =>
      useSpeculativeFastReply(createBaseProps({ fetchFn })),
    );

    await act(async () => {
      result.current.handleSpeculativeCandidateAnswer("I would use a hash map with chaining.");
      await Promise.resolve();
      await Promise.resolve();
    });

    const sentBody = JSON.parse(fetchFn.mock.calls[0][1].body);
    expect(sentBody.focusArea).toBe("Explain trade-offs");
    expect(sentBody.topicFollowUpCount).toBe(1);
    expect(sentBody.code).toBe("const map = new Map();");
    expect(sentBody.conversationHistory).toHaveLength(1);
    expect(sentBody.isLastQuestion).toBe(false);

    let consumed;
    await act(async () => {
      consumed = await result.current.consumeSpeculativeFastReply("I would use a hash map with chaining");
    });

    expect(consumed).toEqual(reply);
    expect(result.current.speculativeHitsRef.current).toBe(1);
    expect(result.current.speculativeDiscardsRef.current).toBe(0);
  });

  it("awaits a matching in-flight prefetch and records hit without discard", async () => {
    const reply = { followUpQuestion: "Follow up from in-flight." };
    let resolveFetch;
    const fetchFn = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { result } = renderHook(() =>
      useSpeculativeFastReply(createBaseProps({ fetchFn })),
    );

    act(() => {
      result.current.handleSpeculativeCandidateAnswer("Using a doubly linked list with a hash map.");
    });

    let consumed;
    const consumePromise = act(async () => {
      const p = result.current.consumeSpeculativeFastReply("Using a doubly linked list with a hash map.");
      resolveFetch({ ok: true, json: async () => reply });
      consumed = await p;
    });
    await consumePromise;

    expect(consumed).toEqual(reply);
    expect(result.current.speculativeHitsRef.current).toBe(1);
    expect(result.current.speculativeDiscardsRef.current).toBe(0);
  });

  it("counts a discard exactly once when transcript changes", async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ followUpQuestion: "Stale question?" }),
    });
    const { result } = renderHook(() =>
      useSpeculativeFastReply(createBaseProps({ fetchFn })),
    );

    await act(async () => {
      result.current.handleSpeculativeCandidateAnswer("Initial answer before continuing to speak.");
      await Promise.resolve();
      await Promise.resolve();
    });

    let consumed;
    await act(async () => {
      consumed = await result.current.consumeSpeculativeFastReply(
        "Completely different final answer after resuming.",
      );
    });

    expect(consumed).toBeNull();
    expect(result.current.speculativeHitsRef.current).toBe(0);
    expect(result.current.speculativeDiscardsRef.current).toBe(1);
  });
});
