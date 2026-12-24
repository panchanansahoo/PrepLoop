/**
 * useInterviewPersistence
 *
 * Manages localStorage drafts, sessionStorage active-session recovery, and
 * debounced remote checkpoint persistence for AI interview sessions.
 * Extracted from useInterviewSession.js.
 */
import { useState, useEffect, useRef, useCallback } from "react";
import {
  getAccountStorageKey,
  readDraft,
  removeDraft,
  writeDraft,
} from "../utils/accountStorage";
import { authFetch } from "../utils/authFetch";
import { AI_INTERVIEW_SESSION_KEY } from "../pages/aiInterviewConfig";

export const MAX_CHECKPOINT_TURNS = 50;
export const ACTIVE_SESSION_MAX_AGE_MS = 3 * 60 * 60 * 1000;
export const DRAFT_SESSION_MAX_AGE_MS = 2 * 60 * 60 * 1000;

export function capCheckpointConversation(conversation = [], maxTurns = MAX_CHECKPOINT_TURNS) {
  if (!Array.isArray(conversation)) return [];
  return conversation.length > maxTurns ? conversation.slice(-maxTurns) : conversation;
}

export function isSessionTimestampFresh(timestamp, maxAgeMs = ACTIVE_SESSION_MAX_AGE_MS, now = Date.now()) {
  if (!timestamp) return false;
  return now - Number(timestamp) < maxAgeMs;
}

export function buildCheckpointPayload({
  conversation = [],
  questionIndex = 0,
  currentQuestion = "",
  elapsed = 0,
  totalQuestions = 13,
  interviewType = "technical",
  interviewerGender = "female",
  code = "",
  language = "javascript",
  notes = "",
  timestamp = Date.now(),
} = {}) {
  return {
    conversation: capCheckpointConversation(conversation),
    questionIndex,
    currentQuestion,
    elapsed,
    totalQuestions,
    interviewType,
    interviewerGender,
    code: typeof code === "string" ? code.slice(0, 50000) : code,
    language,
    notes: typeof notes === "string" ? notes.slice(0, 10000) : notes,
    timestamp,
  };
}

export function useInterviewPersistence({
  accountUserId = null,
  userId = null,
  authLoading = false,
  questionSetCode = null,
  activeSessionStorageKey = "preploop_ai_active_session",
  phase = "lobby",
  phaseRef,
  sessionRecoveredRef,
  customAttemptIdRef,
  questionIndexRef,
  questionBankIdsRef,
  currentQuestionIdRef,
  conversation = [],
  questionIndex = 0,
  currentQuestion = "",
  elapsed = 0,
  totalQuestions = 13,
  interviewType = "technical",
  interviewerGender = "female",
  code = "",
  language = "javascript",
  notes = "",
  transcript = "",
  answerReview = false,
  candidateTurnActive = false,
  stagePlan = null,
  stageLabel = null,
  setIsSessionRecovered,
  setQuestionIndex,
  setCurrentQuestion,
  setTotalQuestions,
  setConversation,
  setElapsed,
  setInterviewType,
  setInterviewerGender,
  setCode,
  setLanguage,
  setNotes,
  setStagePlan,
  setStageLabel,
  setPhase,
  updateLifecycle,
  activeLifecycleValue,
  restoreCandidateTurn,
} = {}) {
  const [savedSession, setSavedSession] = useState(null);
  const checkpointKeyRef = useRef(null);
  const checkpointVersionRef = useRef(0);
  const checkpointTimerRef = useRef(null);

  // ─── Initialize checkpoint key & hydrate newer server checkpoint ───
  useEffect(() => {
    const checkpointIdKey =
      getAccountStorageKey("interview-session:key", accountUserId) ||
      `${AI_INTERVIEW_SESSION_KEY}:key`;
    const storedKey = readDraft(checkpointIdKey, accountUserId);
    const generatedKey =
      storedKey ||
      (typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `interview-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
    checkpointKeyRef.current = generatedKey;
    writeDraft(checkpointIdKey, accountUserId, generatedKey);

    let cancelled = false;
    if (accountUserId) {
      authFetch(`/api/company-interview/checkpoints/${generatedKey}`)
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          const checkpoint = data?.checkpoint;
          if (!cancelled && checkpoint?.payload) {
            checkpointVersionRef.current = checkpoint.version || 0;
            setSavedSession((current) => {
              if (
                current?.timestamp &&
                current.timestamp >= Date.parse(checkpoint.updated_at || 0)
              ) {
                return current;
              }
              return checkpoint.payload;
            });
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
      if (checkpointTimerRef.current) clearTimeout(checkpointTimerRef.current);
    };
  }, [accountUserId]);

  // ─── SessionStorage Active State Recovery on refresh/reload ───
  useEffect(() => {
    if (
      sessionRecoveredRef?.current ||
      authLoading ||
      phaseRef?.current !== "lobby"
    ) {
      return;
    }
    try {
      if (typeof window === "undefined" || !window.sessionStorage) return;
      const storageKey = questionSetCode
        ? `${activeSessionStorageKey}_${questionSetCode}`
        : activeSessionStorageKey;
      let raw = window.sessionStorage.getItem(storageKey);
      if (!raw && questionSetCode) {
        raw = window.sessionStorage.getItem(activeSessionStorageKey);
      }
      if (!raw) return;

      const active = JSON.parse(raw);
      const isFresh = isSessionTimestampFresh(active?.timestamp, ACTIVE_SESSION_MAX_AGE_MS);
      const matchesInterview =
        (active?.questionSetCode || null) === (questionSetCode || null);
      const matchesOwner =
        active?.userId === undefined ||
        active.userId === (accountUserId || null);

      if (active && active.isActive && isFresh && matchesInterview && matchesOwner) {
        if (sessionRecoveredRef) sessionRecoveredRef.current = true;
        setIsSessionRecovered?.(true);

        if (active.attemptId && customAttemptIdRef) {
          customAttemptIdRef.current = active.attemptId;
        }
        if (active.questionIndex !== undefined) {
          setQuestionIndex?.(active.questionIndex);
          if (questionIndexRef) questionIndexRef.current = active.questionIndex;
        }
        if (active.currentQuestion) setCurrentQuestion?.(active.currentQuestion);
        if (active.totalQuestions) setTotalQuestions?.(active.totalQuestions);
        if (Array.isArray(active.conversation) && active.conversation.length > 0) {
          setConversation?.(active.conversation);
        }
        if (active.elapsed) setElapsed?.(active.elapsed);
        if (active.interviewType) setInterviewType?.(active.interviewType);
        if (active.interviewerGender) setInterviewerGender?.(active.interviewerGender);
        if (active.code) setCode?.(active.code);
        if (active.language) setLanguage?.(active.language);
        if (active.notes) setNotes?.(active.notes);
        if (active.stagePlan) setStagePlan?.(active.stagePlan);
        if (active.stageLabel) setStageLabel?.(active.stageLabel);
        if (Array.isArray(active.questionBank) && questionBankIdsRef) {
          questionBankIdsRef.current = active.questionBank;
        }
        if (active.currentQuestionId && currentQuestionIdRef) {
          currentQuestionIdRef.current = active.currentQuestionId;
        }
        if (active.sessionKey) {
          checkpointKeyRef.current = active.sessionKey;
        }

        setPhase?.("interview");
        if (phaseRef) phaseRef.current = "interview";
        if (activeLifecycleValue) {
          updateLifecycle?.(activeLifecycleValue, "session_recovered");
        }
        restoreCandidateTurn?.(active.currentQuestion && active.pendingTranscript);
      }
    } catch (e) {
      console.warn("Failed to recover session from sessionStorage:", e);
    }
  }, [
    accountUserId,
    authLoading,
    questionSetCode,
    activeSessionStorageKey,
    activeLifecycleValue,
    restoreCandidateTurn,
    updateLifecycle,
    phaseRef,
    sessionRecoveredRef,
    customAttemptIdRef,
    questionIndexRef,
    questionBankIdsRef,
    currentQuestionIdRef,
    setIsSessionRecovered,
    setQuestionIndex,
    setCurrentQuestion,
    setTotalQuestions,
    setConversation,
    setElapsed,
    setInterviewType,
    setInterviewerGender,
    setCode,
    setLanguage,
    setNotes,
    setStagePlan,
    setStageLabel,
    setPhase,
  ]);

  // ─── Hydrate local draft checkpoint ───
  useEffect(() => {
    const checkpointDraftKey =
      getAccountStorageKey("interview-session:draft", accountUserId) ||
      AI_INTERVIEW_SESSION_KEY;
    setSavedSession(null);
    try {
      const raw = readDraft(checkpointDraftKey, accountUserId);
      if (raw) {
        const session = JSON.parse(raw);
        if (isSessionTimestampFresh(session?.timestamp, DRAFT_SESSION_MAX_AGE_MS)) {
          setSavedSession(session);
        } else {
          removeDraft(checkpointDraftKey, accountUserId);
        }
      }
    } catch {
      removeDraft(checkpointDraftKey, accountUserId);
    }
  }, [accountUserId]);

  // ─── Persist local draft, sessionStorage active snapshot, and remote checkpoint ───
  useEffect(() => {
    if (phase !== "interview" || conversation.length === 0) return;
    try {
      const payload = buildCheckpointPayload({
        conversation,
        questionIndex,
        currentQuestion,
        elapsed,
        totalQuestions,
        interviewType,
        interviewerGender,
        code,
        language,
        notes,
      });

      const checkpointDraftKey =
        getAccountStorageKey("interview-session:draft", accountUserId) ||
        AI_INTERVIEW_SESSION_KEY;
      writeDraft(
        checkpointDraftKey,
        accountUserId,
        JSON.stringify({
          ...payload,
          sessionKey: checkpointKeyRef.current,
        }),
      );

      if (typeof window !== "undefined" && window.sessionStorage) {
        const activeSessionData = {
          attemptId: customAttemptIdRef?.current,
          userId: userId || null,
          ...payload,
          pendingTranscript:
            candidateTurnActive || answerReview ? transcript.slice(0, 10000) : "",
          stagePlan,
          stageLabel,
          questionSetCode: questionSetCode || undefined,
          questionBank: questionBankIdsRef?.current,
          currentQuestionId: currentQuestionIdRef?.current,
          sessionKey: checkpointKeyRef.current,
          isActive: true,
        };
        window.sessionStorage.setItem(
          activeSessionStorageKey,
          JSON.stringify(activeSessionData),
        );
        if (questionSetCode) {
          window.sessionStorage.setItem(
            `${activeSessionStorageKey}_${questionSetCode}`,
            JSON.stringify(activeSessionData),
          );
        }
      }

      if (userId && checkpointKeyRef.current) {
        const version = checkpointVersionRef.current + 1;
        checkpointVersionRef.current = version;
        if (checkpointTimerRef.current) clearTimeout(checkpointTimerRef.current);
        checkpointTimerRef.current = setTimeout(() => {
          authFetch(`/api/company-interview/checkpoints/${checkpointKeyRef.current}`, {
            method: "PUT",
            body: JSON.stringify({ payload, version }),
          }).catch(() => {});
        }, 750);
      }
    } catch (err) {
      if (err?.name === "QuotaExceededError") {
        console.warn("LocalStorage quota exceeded while saving interview checkpoint:", err);
      }
    }
  }, [
    conversation,
    phase,
    questionIndex,
    currentQuestion,
    elapsed,
    totalQuestions,
    interviewType,
    interviewerGender,
    code,
    language,
    notes,
    transcript,
    answerReview,
    candidateTurnActive,
    stagePlan,
    stageLabel,
    questionSetCode,
    accountUserId,
    userId,
    activeSessionStorageKey,
    customAttemptIdRef,
    questionBankIdsRef,
    currentQuestionIdRef,
  ]);

  const clearSavedSession = useCallback(() => {
    setSavedSession(null);
    try {
      removeDraft(
        getAccountStorageKey("interview-session:draft", accountUserId) ||
          AI_INTERVIEW_SESSION_KEY,
        accountUserId,
      );
      removeDraft(
        getAccountStorageKey("interview-session:key", accountUserId) ||
          `${AI_INTERVIEW_SESSION_KEY}:key`,
        accountUserId,
      );
      window.localStorage.removeItem(AI_INTERVIEW_SESSION_KEY);
      window.localStorage.removeItem(`${AI_INTERVIEW_SESSION_KEY}:key`);
      window.sessionStorage.removeItem("preploop_active_transcript");
      window.sessionStorage.removeItem(activeSessionStorageKey);
      if (questionSetCode) {
        window.sessionStorage.removeItem(
          `${activeSessionStorageKey}_${questionSetCode}`,
        );
      }
      if (checkpointTimerRef.current) clearTimeout(checkpointTimerRef.current);
      if (accountUserId && checkpointKeyRef.current) {
        authFetch(`/api/company-interview/checkpoints/${checkpointKeyRef.current}`, {
          method: "DELETE",
        }).catch(() => {});
      }
    } catch {
      /* empty */
    }
  }, [accountUserId, questionSetCode, activeSessionStorageKey]);

  return {
    savedSession,
    setSavedSession,
    checkpointKeyRef,
    checkpointVersionRef,
    checkpointTimerRef,
    clearSavedSession,
  };
}

export default useInterviewPersistence;
