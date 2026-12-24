import { describe, it, expect } from "vitest";
import {
  MAX_CHECKPOINT_TURNS,
  capCheckpointConversation,
  isSessionTimestampFresh,
  buildCheckpointPayload,
} from "./useInterviewPersistence";

describe("useInterviewPersistence helpers", () => {
  it("caps conversation history to MAX_CHECKPOINT_TURNS most recent entries", () => {
    const items = Array.from({ length: 70 }, (_, i) => ({ id: i }));
    const capped = capCheckpointConversation(items);
    expect(capped).toHaveLength(MAX_CHECKPOINT_TURNS);
    expect(capped[0].id).toBe(20);
    expect(capped[MAX_CHECKPOINT_TURNS - 1].id).toBe(69);
  });

  it("evaluates session timestamp freshness accurately", () => {
    const now = 1_000_000;
    expect(isSessionTimestampFresh(now - 1000, 5000, now)).toBe(true);
    expect(isSessionTimestampFresh(now - 6000, 5000, now)).toBe(false);
    expect(isSessionTimestampFresh(null, 5000, now)).toBe(false);
  });

  it("slices oversized code and notes in buildCheckpointPayload", () => {
    const payload = buildCheckpointPayload({
      conversation: [{ role: "interviewer", content: "Hi" }],
      code: "a".repeat(60000),
      notes: "b".repeat(15000),
      timestamp: 123,
    });
    expect(payload.code).toHaveLength(50000);
    expect(payload.notes).toHaveLength(10000);
    expect(payload.timestamp).toBe(123);
  });
});
