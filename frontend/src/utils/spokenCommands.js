/**
 * spokenCommands.js
 *
 * Strict, short-utterance voice command detector for natural AI interviews.
 * Intercepts commands like "repeat the question", "give me a second",
 * "skip this question", "give me a hint", and "can you rephrase that"
 * locally BEFORE they are sent to the LLM or graded as an interview answer.
 *
 * Conservative by design: requires <= 12 words and full-phrase matches so
 * real technical answers that happen to mention words like "repeat" or
 * "skip" or "pass" are never hijacked.
 */

const MAX_COMMAND_WORDS = 12;

export function normalizeSpokenText(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/[.?!,;:\-—]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const COMMAND_PATTERNS = [
  {
    type: "repeat_question",
    patterns: [
      /^(?:sorry |excuse me )?(?:can|could|would) you (?:please )?repeat(?: the| that| this)?(?: question)?(?: again)?(?: please)?$/,
      /^(?:please )?repeat(?: the| that| this)?(?: question)?(?: again)?(?: please)?$/,
      /^(?:sorry )?(?:can|could|would) you (?:please )?say (?:that|it|the question) again(?: please)?$/,
      /^(?:sorry |excuse me )?say (?:that|it) again(?: please)?$/,
      /^(?:pardon|pardon me|come again|sorry what|what was (?:the|that) question(?: again)?)$/,
      /^i (?:didn'?t|did not|couldn'?t|could not) (?:hear|catch) (?:that|the question|you)(?: well| clearly)?$/,
      /^i missed (?:that|the question)$/,
    ],
  },
  {
    type: "need_a_moment",
    patterns: [
      /^(?:can you )?give me (?:a |one )?(?:moment|second|sec|minute|min)(?: to think)?(?: please)?$/,
      /^(?:just )?(?:one|a) (?:moment|second|sec|minute|min)(?: please)?$/,
      /^(?:hold on|wait a (?:second|sec|moment|minute)|hang on)(?: please)?$/,
      /^(?:i )?need (?:a |one )?(?:moment|second|sec|minute|min)(?: to think)?(?: please)?$/,
      /^let me think(?: for a (?:second|sec|moment|minute))?$/,
    ],
  },
  {
    type: "skip_question",
    patterns: [
      /^(?:please )?skip(?: this| the)?(?: question)?(?: please)?$/,
      /^(?:can we |let'?s |i want to |i'?d like to )?(?:skip|pass on)(?: this| the)?(?: question)?$/,
      /^(?:next question|move on(?: to the next question)?|pass)$/,
    ],
  },
  {
    type: "request_hint",
    patterns: [
      /^(?:hint|any hint|any hints)$/,
      /^(?:please )?(?:(?:can|could) you )?(?:please )?(?:give me |can i (?:get|have) |could (?:i (?:get|have)|you give me) )(?:a |one |another )?hint(?: please)?$/,
      /^i need (?:a |some )?hint$/,
    ],
  },
  {
    type: "clarify_rephrase",
    patterns: [
      /^(?:sorry )?(?:can|could|would) you (?:please )?(?:rephrase|clarify)(?: that| this| the question)?(?: please)?$/,
      /^(?:please )?(?:rephrase|clarify)(?: that| this| the question)?(?: please)?$/,
      /^what do you mean(?: by that)?$/,
    ],
  },
];

/**
 * Returns one of:
 *   "repeat_question" | "need_a_moment" | "skip_question" | "request_hint" | "clarify_rephrase" | null
 */
export function detectSpokenCommand(text) {
  const normalized = normalizeSpokenText(text);
  if (!normalized) return null;

  const words = normalized.split(" ");
  if (words.length > MAX_COMMAND_WORDS) return null;

  for (const entry of COMMAND_PATTERNS) {
    if (entry.patterns.some((rx) => rx.test(normalized))) {
      return entry.type;
    }
  }
  return null;
}

/**
 * Fast check used by silence turn-taking to snap quickly on spoken commands.
 */
export function isSpokenCommand(text) {
  return detectSpokenCommand(text) !== null;
}
