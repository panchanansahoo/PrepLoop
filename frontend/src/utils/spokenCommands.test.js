import { describe, it, expect } from "vitest";
import { detectSpokenCommand, isSpokenCommand } from "./spokenCommands";

describe("spokenCommands", () => {
  it("detects natural repeat-question phrases", () => {
    expect(detectSpokenCommand("Can you repeat the question?")).toBe("repeat_question");
    expect(detectSpokenCommand("Could you please repeat that?")).toBe("repeat_question");
    expect(detectSpokenCommand("Sorry, say that again.")).toBe("repeat_question");
    expect(detectSpokenCommand("Pardon me?")).toBe("repeat_question");
    expect(detectSpokenCommand("I didn't hear the question.")).toBe("repeat_question");
    expect(detectSpokenCommand("What was the question again?")).toBe("repeat_question");
    expect(isSpokenCommand("repeat")).toBe(true);
  });

  it("detects need-a-moment phrases", () => {
    expect(detectSpokenCommand("Give me a second to think.")).toBe("need_a_moment");
    expect(detectSpokenCommand("Hold on, please")).toBe("need_a_moment");
    expect(detectSpokenCommand("Let me think for a moment")).toBe("need_a_moment");
    expect(detectSpokenCommand("I need a moment")).toBe("need_a_moment");
    expect(detectSpokenCommand("one sec")).toBe("need_a_moment");
  });

  it("detects skip, hint, and rephrase commands", () => {
    expect(detectSpokenCommand("Skip this question")).toBe("skip_question");
    expect(detectSpokenCommand("Next question.")).toBe("skip_question");
    expect(detectSpokenCommand("pass")).toBe("skip_question");
    expect(detectSpokenCommand("Can you give me a hint?")).toBe("request_hint");
    expect(detectSpokenCommand("I need a hint")).toBe("request_hint");
    expect(detectSpokenCommand("Could you rephrase that?")).toBe("clarify_rephrase");
    expect(detectSpokenCommand("What do you mean by that?")).toBe("clarify_rephrase");
  });

  it("NEVER hijacks real technical answers that contain command keywords", () => {
    expect(
      detectSpokenCommand(
        "To avoid repeating work we store the result in a Redis cache with a TTL and skip redundant database queries.",
      ),
    ).toBeNull();
    expect(detectSpokenCommand("If I pass a hash map, lookup is O(1) average time.")).toBeNull();
    expect(
      detectSpokenCommand("We can repeat the retry loop three times with exponential backoff and then skip to the fallback."),
    ).toBeNull();
    expect(detectSpokenCommand("Give me a second cache layer and reads become faster.")).toBeNull();
    expect(detectSpokenCommand("")).toBeNull();
    expect(detectSpokenCommand(null)).toBeNull();
  });
});
