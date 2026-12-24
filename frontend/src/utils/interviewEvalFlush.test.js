import { describe, it, expect, vi } from "vitest";
import { flushPendingEvaluations } from "./interviewEvalFlush";

describe("flushPendingEvaluations", () => {
  it("returns zeroes cleanly when there are no pending items", async () => {
    const res = await flushPendingEvaluations({ items: [] });
    expect(res).toEqual({ flushedCount: 0, timedOut: false, markedCount: 0 });
  });

  it("aborts timed-out items and marks unscored vs skipped accurately", async () => {
    const abortFn = vi.fn();
    const upsertFeedback = vi.fn();
    const onTimeout = vi.fn();
    const neverResolving = new Promise(() => {});

    const res = await flushPendingEvaluations({
      items: [
        { id: "turn-1", promise: neverResolving, controller: { abort: abortFn } },
        { id: "turn-2", promise: neverResolving, controller: { abort: abortFn } },
        { id: "turn-3", promise: neverResolving, controller: { abort: abortFn } },
      ],
      timeoutMs: 15,
      getConversation: () => [
        { role: "candidate", turnId: "turn-2", isSkipped: true },
        { role: "feedback", turnId: "turn-3", score: 85 },
      ],
      upsertFeedback,
      onTimeout,
    });

    expect(res.timedOut).toBe(true);
    expect(res.markedCount).toBe(2);
    expect(abortFn).toHaveBeenCalledTimes(3);
    expect(onTimeout).toHaveBeenCalledTimes(1);

    expect(upsertFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: "turn-1", status: "not_scored", score: null, isUnscored: true }),
    );
    expect(upsertFeedback).toHaveBeenCalledWith(
      expect.objectContaining({ turnId: "turn-2", status: "skipped", score: null, isSkipped: true }),
    );
  });

  it("skips cancelled turns when marking feedback", async () => {
    const upsertFeedback = vi.fn();
    const res = await flushPendingEvaluations({
      items: [{ id: "cancelled-1", promise: Promise.resolve() }],
      timeoutMs: 100,
      cancelledTurnIds: new Set(["cancelled-1"]),
      upsertFeedback,
    });

    expect(res.timedOut).toBe(false);
    expect(res.markedCount).toBe(0);
    expect(upsertFeedback).not.toHaveBeenCalled();
  });
});
