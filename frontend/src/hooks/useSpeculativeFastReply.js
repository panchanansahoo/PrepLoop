/**
 * useSpeculativeFastReply
 *
 * Manages speculative `/api/company-interview/fast-reply` prefetching during
 * candidate mid-silence pauses:
 *  - Skips prefetching in Lite / Minimal / Waitlist degradation modes or when disabled.
 *  - Sends context-complete payload aligned with `/follow-up`.
 *  - Awaits a matching in-flight request briefly on submit instead of duplicating it.
 *  - Tracks hit/discard telemetry accurately (no double-counting or counting hits as discards).
 */
import { useRef, useCallback } from "react";
import { authFetch } from "../utils/authFetch";

export function normalizeSpeculativeText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[.,!?;:]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function doesSpeculativeTextMatch(specText, finalText) {
  const finalTrimmed = String(finalText || "").trim();
  const specTrimmed = String(specText || "").trim();
  if (!finalTrimmed || !specTrimmed) return false;
  if (specTrimmed === finalTrimmed) return true;
  const normFinal = normalizeSpeculativeText(finalTrimmed);
  const normSpec = normalizeSpeculativeText(specTrimmed);
  return normFinal.length >= 10 && normSpec === normFinal;
}

export function useSpeculativeFastReply({
  speculationAllowed = true,
  degradationMode = "normal",
  currentQuestion = "",
  questionIndexRef,
  totalQuestions = 8,
  topicFollowUpCountRef,
  focusArea = "",
  experienceLevel = "fresher",
  code = "",
  interviewType = "technical",
  stageApiMap = {},
  targetCompany = "Google",
  targetRole = "Software Engineer",
  conversationRef,
  conversation = [],
  latestCompletedScoreRef,
  completedScoresRef,
  isSendingRef,
  speakSequenceCancelledRef,
  onSpeculativeResolved,
  fetchFn = authFetch,
} = {}) {
  const speculativeFastReplyRef = useRef(null);
  const speculativeAbortControllerRef = useRef(null);
  const speculativePromiseRef = useRef(null);
  const speculativeAnswerTextRef = useRef("");
  const speculativeHitsRef = useRef(0);
  const speculativeDiscardsRef = useRef(0);

  const resetRefs = useCallback(() => {
    speculativeAbortControllerRef.current = null;
    speculativeFastReplyRef.current = null;
    speculativePromiseRef.current = null;
    speculativeAnswerTextRef.current = "";
  }, []);

  const abortSpeculative = useCallback(
    ({ countDiscard = true } = {}) => {
      if (speculativeAbortControllerRef.current) {
        speculativeAbortControllerRef.current.abort();
        if (countDiscard) {
          speculativeDiscardsRef.current += 1;
        }
      }
      resetRefs();
    },
    [resetRefs],
  );

  const handleSpeculativeCandidateAnswer = useCallback(
    (textSoFar) => {
      if (!textSoFar || textSoFar.length < 15) return;
      if (
        !speculationAllowed ||
        degradationMode === "lite" ||
        degradationMode === "minimal" ||
        degradationMode === "waitlist"
      ) {
        return;
      }

      const cleanText = textSoFar.trim();
      if (
        speculativeFastReplyRef.current?.answer === cleanText ||
        speculativeAnswerTextRef.current === cleanText
      ) {
        return;
      }
      if (isSendingRef?.current || speakSequenceCancelledRef?.current) return;

      if (speculativeAbortControllerRef.current) {
        speculativeAbortControllerRef.current.abort();
        speculativeAbortControllerRef.current = null;
        speculativeDiscardsRef.current += 1;
      }

      const controller = new AbortController();
      speculativeAbortControllerRef.current = controller;
      speculativeAnswerTextRef.current = cleanText;

      const resolvedStage = stageApiMap[interviewType] || "Technical";
      const resolvedCompany = targetCompany || "Google";
      const resolvedRole = targetRole || "Software Engineer";
      const nextQuestionNumber = (questionIndexRef?.current ?? 0) + 1;
      const isLastQ = nextQuestionNumber >= totalQuestions;
      const historySource = conversationRef?.current || conversation || [];

      const payload = {
        previousQuestion: currentQuestion,
        userAnswer: cleanText,
        questionNumber: nextQuestionNumber,
        totalQuestions,
        topicFollowUpCount: topicFollowUpCountRef?.current ?? 0,
        isLastQuestion: isLastQ,
        focusArea: focusArea || undefined,
        experienceLevel,
        code: (code || "").trim() || undefined,
        company: resolvedCompany,
        role: resolvedRole,
        stage: resolvedStage,
        conversationHistory: historySource
          .filter(
            (m) =>
              m.role === "interviewer" ||
              m.role === "candidate" ||
              m.role === "clarification-question",
          )
          .slice(-20)
          .map((m) => ({
            role: m.role === "interviewer" ? "interviewer" : "candidate",
            content: m.cleanContent || m.content,
          })),
        lastScore: latestCompletedScoreRef?.current,
        cumulativeScores: completedScoresRef?.current,
      };

      speculativePromiseRef.current = fetchFn("/api/company-interview/fast-reply", {
        method: "POST",
        body: JSON.stringify(payload),
        signal: controller.signal,
      })
        .then(async (res) => {
          if (controller.signal.aborted) return null;
          if (res && res.ok) {
            const resData = await res.json();
            if (!controller.signal.aborted) {
              speculativeFastReplyRef.current = {
                answer: cleanText,
                data: resData,
                timestamp: Date.now(),
              };
              if (speculativeAbortControllerRef.current === controller) {
                speculativeAbortControllerRef.current = null;
              }
              try {
                onSpeculativeResolved?.(resData);
              } catch { /* non-fatal TTS prefetch hook */ }
              return resData;
            }
          }
          if (speculativeAbortControllerRef.current === controller) {
            speculativeAbortControllerRef.current = null;
          }
          return null;
        })
        .catch((err) => {
          if (speculativeAbortControllerRef.current === controller) {
            speculativeAbortControllerRef.current = null;
          }
          if (err?.name !== "AbortError") {
            console.warn(
              "[Interview Speculative] Prefetch aborted or failed:",
              err?.message,
            );
          }
          return null;
        });
    },
    [
      speculationAllowed,
      degradationMode,
      currentQuestion,
      questionIndexRef,
      totalQuestions,
      topicFollowUpCountRef,
      focusArea,
      experienceLevel,
      code,
      interviewType,
      stageApiMap,
      targetCompany,
      targetRole,
      conversationRef,
      conversation,
      latestCompletedScoreRef,
      completedScoresRef,
      isSendingRef,
      speakSequenceCancelledRef,
      onSpeculativeResolved,
      fetchFn,
    ],
  );

  const consumeSpeculativeFastReply = useCallback(
    async (fullAnswer, { timeoutMs = 2500, ttlMs = 12000 } = {}) => {
      let data = null;

      // 1. Await matching in-flight prefetch briefly instead of aborting and duplicating the request.
      if (
        !speculativeFastReplyRef.current &&
        speculativePromiseRef.current &&
        doesSpeculativeTextMatch(speculativeAnswerTextRef.current, fullAnswer)
      ) {
        let inFlightTimer = null;
        try {
          const resolvedSpec = await Promise.race([
            speculativePromiseRef.current,
            new Promise((resolve) => {
              inFlightTimer = setTimeout(() => resolve(null), timeoutMs);
            }),
          ]);
          if (resolvedSpec) {
            data = resolvedSpec;
            speculativeHitsRef.current += 1;
            console.log("[Interview] ⚡ Speculative Fast-Reply HIT (awaited in-flight)!");
          }
        } finally {
          if (inFlightTimer) clearTimeout(inFlightTimer);
        }
      }

      // 2. Otherwise check completed cache entry within TTL.
      const cached = speculativeFastReplyRef.current;
      if (
        !data &&
        cached &&
        doesSpeculativeTextMatch(cached.answer, fullAnswer) &&
        Date.now() - cached.timestamp < ttlMs
      ) {
        console.log(
          "[Interview] ⚡ Speculative Fast-Reply HIT (Exact/Normalized match)! Reusing pre-generated spoken response.",
        );
        data = cached.data;
        speculativeHitsRef.current += 1;
      }

      const hadPendingOrCached = Boolean(
        speculativeFastReplyRef.current || speculativePromiseRef.current,
      );

      if (data) {
        // Hit consumed cleanly — clear refs without counting as a discard.
        abortSpeculative({ countDiscard: false });
        return data;
      }

      if (hadPendingOrCached) {
        console.log(
          "[Interview] 🔄 Speculative Fast-Reply DISCARDED: transcript changed after mid-pause or timed out. Regenerating.",
        );
        const hadActiveController = Boolean(speculativeAbortControllerRef.current);
        abortSpeculative({ countDiscard: hadActiveController });
        if (!hadActiveController) {
          speculativeDiscardsRef.current += 1;
        }
      } else {
        resetRefs();
      }

      return null;
    },
    [abortSpeculative, resetRefs],
  );

  return {
    abortSpeculative,
    handleSpeculativeCandidateAnswer,
    consumeSpeculativeFastReply,
    speculativeHitsRef,
    speculativeDiscardsRef,
    speculativeFastReplyRef,
    speculativePromiseRef,
    speculativeAnswerTextRef,
    speculativeAbortControllerRef,
  };
}

export default useSpeculativeFastReply;
