import { getAccountStorageKey, readDraft, removeDraft, updateInterviewHistory, writeDraft } from '../utils/accountStorage';
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { authFetch } from "../utils/authFetch";
import { useVoiceAI } from "./useVoiceAI";
import useInterviewIntelligence from "./useInterviewIntelligence";
import { useAuth } from "../context/AuthContext";
import { buildAuthHeaders } from "../utils/authHeaders";
import { useInterviewSilenceManager, CONSECUTIVE_SILENT_THRESHOLD } from "./useInterviewSilenceManager";
import {
  getThinkingDelayMs,
  getInterviewerReaction,
  getConversationalTransition,
  getSilencePrompt,
  SILENCE_PROMPT_COOLDOWN_MS,
  getQuestionTimeLimit,
  getModeConfig,
  logInterviewTelemetry,
  recordTurnEvent,
  PACING_MODES,
  classifyCandidateAnswer,
  decideNextTurnAction,
  STAGE_SILENCE_THRESHOLDS,
  getStageSilenceThreshold,
  STAGE_THOUGHT_STARTERS,
} from "../pages/aiInterviewTiming";
import {
  playTurnChime,
  playSentChime,
  playWarningChime,
  playThinkingSound,
} from "../utils/interviewSounds";
import useBackchannelPlayer from "./useBackchannelPlayer";
import {
  BOILERPLATE,
  AI_INTERVIEW_GENDER_STORAGE_KEY,
  AI_INTERVIEW_SESSION_KEY,
  readStoredInterviewerGender,
  STAGE_MAP,
  formatTime,
} from "../pages/aiInterviewConfig";
import { CODE_DELIMITER_MARKER } from "../pages/aiInterviewRuntime";
import { getMoodProsody } from "../pages/aiInterviewVoiceUtils";
import { correctSttTechnicalTerms, stripFillersForLlm, respellForTts } from "../utils/technicalPronunciation";

export const INTERVIEW_LIFECYCLE = {
  IDLE: "idle",
  STARTING: "starting",
  ACTIVE: "active",
  PAUSED: "paused",
  RECONNECTING: "reconnecting",
  ENDED: "ended",
  ERROR: "error",
};

export const AI_ACTIVE_SESSION_STORAGE_KEY = "preploop_active_interview_session";

const STAGE_API_MAP = {
  coding: "DSA / Coding",
  dsa: "DSA / Coding",
  "system-design": "System Design",
  behavioral: "Behavioral",
  product: "Technical",
  "data-science": "Technical",
  "ai-llm": "Technical",
  hr: "HR",
  technical: "Technical",
};

const SKILL_MAP = {
  coding: ["Data Structures", "Algorithms", "Problem Solving"],
  dsa: ["Data Structures", "Algorithms", "Complexity Analysis"],
  "system-design": ["System Design", "Scalability", "Distributed Systems"],
  behavioral: ["Leadership", "Stakeholder Communication", "Ownership"],
  product: ["Product Thinking", "Prioritization", "Execution"],
  "data-science": ["Machine Learning", "Data Analysis", "Experimentation"],
  "ai-llm": ["LLM Applications", "Prompt Engineering", "Evaluation"],
};

function sanitizeOpeningQuestionText(text, stage) {
  if (!text || typeof text !== "string") return text;
  let q = text.trim();
  // Strip interview agenda/schedule breakdowns and time allocations
  q = q.replace(/(?:We'll|We will|We have|I have)\s+spend\s+[^.?!]+:[^.?!]+[.?!]/gi, "");
  q = q.replace(/(?:We'll|We will|We have|I have)\s+spend\s+about\s+[^.?!]+[.?!]/gi, "");
  q = q.replace(/(?:We'll|We will|Today we will)\s+spend\s+[^.?!]+[.?!]/gi, "");
  q = q.replace(/quick introductions,[^.?!]+[.?!]/gi, "");
  q = q.replace(/around twenty-five minutes[^.?!]+[.?!]/gi, "");
  q = q.replace(/around \d+ minutes[^.?!]+[.?!]/gi, "");
  q = q.replace(/I'm listening for clear examples[^.?!]+[.?!]/gi, "");
  q = q.replace(/We'll start with quick introductions[^.?!]+[.?!]/gi, "");

  // Strip format check / gatekeeper questions
  const metaPatterns = [
    /Any questions about the format(?: before we start| before we begin)?\??/gi,
    /Any questions before we start\??/gi,
    /Any questions before we begin\??/gi,
    /Do you have any questions before we (?:start|begin|jump in|get started)\??/gi,
    /Are you ready to (?:start|begin)\??/gi,
    /Shall we (?:start|begin)\??/gi,
    /Ready to (?:start|begin)\??/gi,
  ];
  for (const pattern of metaPatterns) {
    q = q.replace(pattern, "").trim();
  }

  const hasRealQuestion = /(introduce yourself|tell me about|walk me through|can you|could you|describe|what brings you|how would you|given an?|design an?|explain|share with me|let's start|to begin|what is|how do you)/i.test(q);
  if (!hasRealQuestion || (!q.endsWith("?") && !q.endsWith("."))) {
    const stageLower = String(stage || "").toLowerCase();
    if (stageLower.includes("behavioral") || stageLower.includes("hr")) {
      q = q.replace(/[.\s]+$/, "") + ". Please introduce yourself in a minute or two, focusing on your background and what brings you to this opportunity.";
    } else if (stageLower.includes("technical")) {
      q = q.replace(/[.\s]+$/, "") + ". To kick things off, please introduce yourself and walk me through a technical project you built recently.";
    }
  }
  return q.replace(/\s{2,}/g, " ").trim();
}

function getInterviewVoicePersona(interviewType) {
  const normalizedType = String(interviewType || "").toLowerCase();
  if (["coding", "dsa", "system-design", "data-science", "ai-llm"].includes(normalizedType)) {
    return "analytical";
  }
  if (normalizedType === "hr") return "formal";
  return "friendly";
}

export function useInterviewSession(options = {}) {
  const defaultPacingMode = options?.defaultPacingMode || "realistic";
  const [pacingMode, setPacingMode] = useState(defaultPacingMode);
  const [needAMomentCount, setNeedAMomentCount] = useState(0);
  const [checkInActive, setCheckInActive] = useState(false);
  const [wrapUpWarning, setWrapUpWarning] = useState(false);
  const silenceNudgeTimerRef = useRef(null);
  const silenceCheckInTimerRef = useRef(null);
  const silenceAutoAdvanceTimerRef = useRef(null);
  const proactiveSuggestionTimerRef = useRef(null);
  const lastSilencePromptTimeRef = useRef(0);
  const currentDifficultyRef = useRef(options?.difficulty || "medium");
  const [currentDifficulty, setCurrentDifficulty] = useState(options?.difficulty || "medium");
  const [adaptiveNotice, setAdaptiveNotice] = useState(null);
  const wrapUpTimerRef = useRef(null);
  const recentOpenersRef = useRef([]);
  const { user: _user, loading: authLoading, getAuthHeaders: authHeadersFn } = useAuth();
  const accountUserId = _user?.isGuest ? null : (_user?.id || null);
  const getAuthHeaders = useCallback((extra = {}) => {
    if (typeof authHeadersFn === 'function') {
      return authHeadersFn(extra);
    }
    return buildAuthHeaders(_user);
  }, [authHeadersFn, _user]);

  const [phase, setPhase] = useState("lobby");
  const [isOnline, setIsOnline] = useState(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const isOnlineRef = useRef(
    typeof navigator === "undefined" ? true : navigator.onLine,
  );

  useEffect(() => {
    const handleOnline = () => {
      isOnlineRef.current = true;
      setIsOnline(true);
    };
    const handleOffline = () => {
      isOnlineRef.current = false;
      setIsOnline(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);
  const [lifecycleState, setLifecycleState] = useState(INTERVIEW_LIFECYCLE.IDLE);
  const lifecycleStateRef = useRef(INTERVIEW_LIFECYCLE.IDLE);
  const [reconnectAttempt, setReconnectAttempt] = useState(0);
  // ─── Custom Admin Question Set / Candidate Token State ───
  const searchParams =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : null;

  const multiRoundCtx = useMemo(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem("multiRoundContext");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, []);

  const initialCompany = useMemo(() => {
    const fromParam = searchParams?.get("company");
    if (fromParam) return fromParam;
    if (multiRoundCtx?.company) return multiRoundCtx.company;
    const key = getAccountStorageKey("last-company", accountUserId);
    const stored = key ? readDraft(key, accountUserId) : null;
    if (stored) return stored;
    return "";
  }, [searchParams, multiRoundCtx, accountUserId]);

  const initialRole = useMemo(() => {
    const fromParam = searchParams?.get("role");
    if (fromParam) return fromParam;
    if (multiRoundCtx?.role) return multiRoundCtx.role;
    const key = getAccountStorageKey("last-role", accountUserId);
    const stored = key ? readDraft(key, accountUserId) : null;
    if (stored) return stored;
    return "";
  }, [searchParams, multiRoundCtx, accountUserId]);

  const initialExperience = useMemo(() => {
    const diff = searchParams?.get("difficulty") || multiRoundCtx?.difficulty;
    if (diff) {
      return String(diff).toLowerCase() === "easy" ? "fresher" : "experienced";
    }
    const exp = searchParams?.get("experience");
    if (exp) return String(exp).toLowerCase();
    return "fresher";
  }, [searchParams, multiRoundCtx]);

  const initialInterviewType = useMemo(() => {
    const stage = searchParams?.get("stage") || multiRoundCtx?.stage;
    if (stage) {
      const s = String(stage).toLowerCase();
      if (s.includes("hr") || s.includes("behavioral")) return "hr";
      if (s.includes("peer")) return "peer";
      return "technical";
    }
    const t = searchParams?.get("type") || searchParams?.get("interviewType");
    if (t) return String(t).toLowerCase();
    return "technical";
  }, [searchParams, multiRoundCtx]);

  const [interviewType, setInterviewType] = useState(initialInterviewType);
  const [realtimeMode, setRealtimeMode] = useState(false);
  const [interviewerGender, setInterviewerGender] = useState(
    readStoredInterviewerGender,
  );
  const initialQuestionSetCode =
    options?.token ||
    options?.questionSetCode ||
    searchParams?.get("token") ||
    searchParams?.get("set") ||
    null;
  const initialFocusArea = options?.focusArea || "";
  const [questionSetCode, setQuestionSetCode] = useState(initialQuestionSetCode);
  const [focusArea, setFocusArea] = useState(initialFocusArea);
  useEffect(() => {
    if (typeof options?.focusArea === "string" && options.focusArea !== focusArea) {
      setFocusArea(options.focusArea);
    }
  }, [options?.focusArea, focusArea]);
  const isVoiceOnly = Boolean(questionSetCode);
  const [customQuestionSet, setCustomQuestionSet] = useState(null);
  const [questionSetLoading, setQuestionSetLoading] = useState(false);
  const [questionSetError, setQuestionSetError] = useState(null);
  const [questionSetAccessError, setQuestionSetAccessError] = useState(null);
  const [questionSetPasscode, setQuestionSetPasscode] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [candidateName, setCandidateName] = useState("");

  // Sync token whenever options or search params change dynamically
  useEffect(() => {
    const raw = options?.token || options?.questionSetCode || null;
    const sanitized = raw ? String(raw).trim() : null;
    if (sanitized && sanitized !== questionSetCode) {
      setQuestionSetCode(sanitized);
    }
  }, [options?.token, options?.questionSetCode, questionSetCode]);
  const allAdminQuestionsRef = useRef([]);
  const customQuestionSetRef = useRef(null);
  const customAttemptIdRef = useRef(null);
  const sessionRecoveredRef = useRef(false);
  const [isSessionRecovered, setIsSessionRecovered] = useState(false);
  const questionBankIdsRef = useRef([]);
  const currentQuestionIdRef = useRef(null);
  const submissionSentRef = useRef(false);
  const sessionSavedRef = useRef(false);
  const saveIdempotencyKeyRef = useRef(
    `ai-interview-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
  );
  const [submissionStatus, setSubmissionStatus] = useState(null);

  useEffect(() => {
    if (!questionSetCode) return;
    let isCancelled = false;

    async function loadQuestionSet() {
      setQuestionSetLoading(true);
      setQuestionSetError(null);
      try {
        const res = await authFetch(`/api/interview/question-set/${questionSetCode}`);
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || "Failed to load question set");
        }
        const data = await res.json();
        if (!isCancelled && data?.questionSet) {
          const qs = data.questionSet;
          setCustomQuestionSet(qs);
          customQuestionSetRef.current = qs;
          allAdminQuestionsRef.current = qs.questions || [];
          if (qs.interviewType) {
            setInterviewType(qs.interviewType);
          }
          if (qs.questionCount) {
            setTotalQuestions(qs.questionCount);
          }
          if (qs.settings?.companyName) {
            setTargetCompany(qs.settings.companyName);
          }
          if (qs.settings?.roleName) {
            setTargetRole(qs.settings.roleName);
          }
        }
      } catch (err) {
        if (!isCancelled) {
          console.error("[useInterviewSession] Question set load error:", err);
          setQuestionSetError(err.message);
        }
      } finally {
        if (!isCancelled) {
          setQuestionSetLoading(false);
        }
      }
    }

    loadQuestionSet();
    return () => {
      isCancelled = true;
    };
  }, [questionSetCode, authFetch]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        AI_INTERVIEW_GENDER_STORAGE_KEY,
        interviewerGender,
      );
    } catch { /* empty */ }
  }, [interviewerGender]);

  const voiceHookRef = useRef(null);
  const [activeTab, setActiveTab] = useState("code");
  const [language, setLanguage] = useState("python");
  const [code, setCode] = useState(BOILERPLATE.python);
  const [lineCount, setLineCount] = useState(1);
  const [elapsed, setElapsed] = useState(0);
  const timerRef = useRef(null);
  const [isPaused, setIsPaused] = useState(false);
  const [totalPauseTime, setTotalPauseTime] = useState(0);
  const pauseStartRef = useRef(null);
  const [questionElapsed, setQuestionElapsed] = useState(0);
  const questionTimerRef = useRef(null);
  const [currentQuestion, setCurrentQuestion] = useState("");
  const [questionIndex, setQuestionIndex] = useState(0);
  const [totalQuestions, setTotalQuestions] = useState(6);
  const [stageLabel, setStageLabel] = useState("");
  const [stagePlan, setStagePlan] = useState(null);
  const [loading, setLoading] = useState(false);
  const [consecutiveSilentQuestions, setConsecutiveSilentQuestions] =
    useState(0);
  const consecutiveSilentQuestionsRef = useRef(0);
  useEffect(() => {
    consecutiveSilentQuestionsRef.current = consecutiveSilentQuestions;
  }, [consecutiveSilentQuestions]);
  const [scoreCue, setScoreCue] = useState(null);
  const [activeHint, setActiveHint] = useState(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [cameraOn, setCameraOn] = useState(true);
  const [bookmarked, setBookmarked] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [candidateTurnActive, setCandidateTurnActive] = useState(false);
  const candidateTurnActiveRef = useRef(false);
  const [interviewerVideoReady, setInterviewerVideoReady] = useState({
    speaking: false,
    listening: false,
  });
  const [interviewerVisibleMode, setInterviewerVisibleMode] =
    useState("listening");
  const [interviewerMood, setInterviewerMood] = useState("neutral");
  const [realisticJitter, setRealisticJitter] = useState(false);
  const [whiteboardSnapshot, setWhiteboardSnapshot] = useState(null);
  const wasRescuedRef = useRef(false);
  const rescueCountRef = useRef(0);
  const liveCodeReviewCountRef = useRef(0);
  const lastLiveCodeReviewedRef = useRef("");
  const sendAnswerRef = useRef(null);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [cameraError, setCameraError] = useState(null);
  const [showEndConfirm, setShowEndConfirm] = useState(false);
  const [awaitingAnswer, setAwaitingAnswer] = useState(false);
  const [answerReview, setAnswerReview] = useState(false);
  const lastSpeechTimestampRef = useRef(0);
  const [transcript, setTranscriptRaw] = useState("");
  const isListeningRef = useRef(false);


  const isSendingRef = useRef(false);
  const followUpAbortControllerRef = useRef(null);
  const currentTurnEvalAbortControllerRef = useRef(null);
  const currentTurnIdRef = useRef(0);
  const latestCompletedScoreRef = useRef(null);
  const completedScoresRef = useRef([]);
  const rollingScoresRef = useRef([]);
  const totalTurnsCountRef = useRef(0);
  const resumedTurnsCountRef = useRef(0);
  const sttEndedAtRef = useRef(0);
  const lastSpeechDetectedAtRef = useRef(0);
  const pendingEvalPromiseRef = useRef(null);
  const pendingEvalsRef = useRef([]);
  const cancelledTurnIdsRef = useRef(new Set());
  const recordedTurnsRef = useRef(new Set());
  const pendingFollowUpRef = useRef(null);
  const submittedQuestionKeyRef = useRef(null);
  const ttsAudioRef = useRef(null);
  const topicFollowUpCountRef = useRef(0);
  const emptyTranscriptCountRef = useRef(0);
  const handleEmptyTranscriptRef = useRef(null);
  const limitChimePlayedRef = useRef(false);

  const setTranscript = useCallback((val) => {
    setTranscriptRaw(typeof val === "function" ? val : val || "");
  }, []);

  const speculativeFastReplyRef = useRef(null);
  const speculativeAbortControllerRef = useRef(null);
  const speculativePromiseRef = useRef(null);
  const handleSpeculativeCandidateAnswerRef = useRef(null);
  const abortSpeculativeRef = useRef(null);
  const speculativeHitsRef = useRef(0);
  const speculativeDiscardsRef = useRef(0);
  const [degradationMode, setDegradationMode] = useState("normal");
  const [speculationAllowed, setSpeculationAllowed] = useState(true);
  const [candidatePacingOffset, setCandidatePacingOffset] = useState(0);
  const candidatePausesRef = useRef([]);
  const turnsSinceLastBackchannelRef = useRef(3);
  const [isStillListening, setIsStillListening] = useState(false);

  const isCodingRound = /dsa|coding|oa/i.test(STAGE_API_MAP[interviewType] || interviewType || "") || activeTab === "code";

  const voiceAI = useVoiceAI({
    pacingMode,
    stage: STAGE_API_MAP[interviewType] || "Technical",
    candidatePacingOffset,
    isCodingRound,
    enableInterrupt: false,
    enableBackchannel: false,
    onResumeSpeech: useCallback((draft) => {
      console.log("[Interview] Speech resumed in 2s resume window! Aborting pending follow-up and stopping audio.");
      resumedTurnsCountRef.current += 1;
      const totalTurns = Math.max(1, totalTurnsCountRef.current);
      const resumeRate = (resumedTurnsCountRef.current / totalTurns) * 100;
      logInterviewTelemetry("turn_resume_rate", {
        resumeRate,
        resumedTurns: resumedTurnsCountRef.current,
        totalTurns,
      });
      if (resumeRate > 15) {
        console.warn(`[Interview Telemetry] Turn resume rate is high (${resumeRate.toFixed(1)}%). Consider lengthening silence thresholds.`);
      }

      if (currentTurnEvalAbortControllerRef.current) {
        currentTurnEvalAbortControllerRef.current.abort();
        currentTurnEvalAbortControllerRef.current = null;
      }
      if (followUpAbortControllerRef.current) {
        followUpAbortControllerRef.current.abort();
        followUpAbortControllerRef.current = null;
      }
      abortSpeculativeRef.current?.();

      const cancelledTurnId = currentTurnIdRef.current;
      if (cancelledTurnId) {
        cancelledTurnIdsRef.current.add(cancelledTurnId);
        recordedTurnsRef.current.delete(
          `${questionIndexRef.current}:${currentQuestion}`,
        );
      }
      if (pendingFollowUpRef.current?.turnId === cancelledTurnId) {
        pendingFollowUpRef.current = null;
      }
      pendingEvalsRef.current = (pendingEvalsRef.current || []).filter((e) => e.id !== cancelledTurnId);
      pendingEvalPromiseRef.current = null;

      // Roll back interviewer reply and candidate message for this cancelled turn
      setConversation((prev) => prev.filter((m) => m.turnId !== cancelledTurnId));

      speakSequenceCancelledRef.current = true;
      voiceHookRef.current?.interrupt?.();
      voiceHookRef.current?.stopImmediateBackchannel?.();
      if (ttsAudioRef.current) {
        try {
          ttsAudioRef.current.pause();
          ttsAudioRef.current.currentTime = 0;
        } catch { /* no-op */ }
        ttsAudioRef.current = null;
      }
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      setAiSpeaking(false);
      setLoading(false);
      setInterviewerStatus("");
      setCandidateTurnActive(true);
      candidateTurnActiveRef.current = true;
      setTranscriptRaw(draft);
    }, []),
    onAnswer: useCallback((answerText, meta = {}) => {
      sttEndedAtRef.current = Date.now();
      const lastSpeechTime = meta?.lastSpeechAt || lastSpeechTimestampRef.current || Date.now();
      lastSpeechDetectedAtRef.current = lastSpeechTime;
      const pauseSample = Date.now() - lastSpeechTime;
      if (pauseSample > 300 && pauseSample < 8000) {
        candidatePausesRef.current.push(pauseSample);
        if (candidatePausesRef.current.length > 5) candidatePausesRef.current.shift();
        const avgPause = candidatePausesRef.current.reduce((a, b) => a + b, 0) / candidatePausesRef.current.length;
        if (avgPause > 2400) {
          setCandidatePacingOffset(350);
        } else if (avgPause < 1300) {
          setCandidatePacingOffset(-200);
        } else {
          setCandidatePacingOffset(0);
        }
      }
      const completeAnswer = (answerText || "").trim();
      setTranscriptRaw(completeAnswer);
      const isSilentAnswer =
        !completeAnswer ||
        completeAnswer === "I do not have a response to this question.";
      const updatedSilent = isSilentAnswer ? consecutiveSilentQuestionsRef.current + 1 : 0;
      consecutiveSilentQuestionsRef.current = updatedSilent;
      setConsecutiveSilentQuestions(updatedSilent);

      if (completeAnswer && !isSilentAnswer) {
        emptyTranscriptCountRef.current = 0;
        setAnswerReview(false);
        if (sendAnswerRef.current) {
          sendAnswerRef.current(false, completeAnswer, meta);
        }
      } else if (meta?.isAutoSkip || meta?.submissionType === "user_done") {
        setAnswerReview(false);
        if (sendAnswerRef.current) {
          sendAnswerRef.current(true, null, meta);
        }
      } else {
        // Failure handling: STT returned an empty transcript.
        // Don't advance turn. Prompt user to repeat or type.
        setAnswerReview(false);
        handleEmptyTranscriptRef.current?.();
      }
    }, []),
    onSpeechStart: useCallback(() => {
      setAwaitingAnswer(false);
      setInterviewerStatus("");
    }, []),
    onTranscriptUpdate: useCallback((partial) => {
      setTranscriptRaw(partial || "");
    }, []),
    interviewType,
    personaGender: interviewerGender,
    persona: getInterviewVoicePersona(interviewType),
    question: currentQuestion,
    getAuthHeaders,
    isPaused: isPaused || !isOnline,
    onSpeculativeCandidateAnswer: (text) => handleSpeculativeCandidateAnswerRef.current?.(text),
    onAbortSpeculative: () => abortSpeculativeRef.current?.(),
  });
  voiceHookRef.current = voiceAI;

  const updateLifecycle = useCallback((nextState, reason = "") => {
    if (lifecycleStateRef.current !== nextState) {
      const prev = lifecycleStateRef.current;
      lifecycleStateRef.current = nextState;
      setLifecycleState(nextState);
      try {
        logInterviewTelemetry("interview_lifecycle_change", {
          from: prev,
          to: nextState,
          reason,
          interviewType,
          isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        });
      } catch { /* telemetry safe */ }
    }
  }, [interviewType]);



  const sessionError = useMemo(() => {
    if (!isOnline && phase === "interview") {
      return {
        type: "network",
        title: "Connection Lost",
        message: pendingFollowUpRef.current
          ? "Your network connection dropped right after submitting your answer. Your answer is saved — reconnect to resume on this question."
          : "Your network connection was interrupted. Spoken words, code, and progress are saved in this session.",
        actionText: "Reconnect Now",
        actionType: "reconnect",
        fallbackText: !isVoiceOnly && !pendingFollowUpRef.current ? "Type Your Answers" : null,
        fallbackType: !isVoiceOnly && !pendingFollowUpRef.current ? "switch_typed" : null,
        canRetry: true,
      };
    }
    if (voiceAI.state === "error" || voiceAI.errorMessage) {
      const code = voiceAI.errorCode;
      if (code === "not-allowed") {
        return {
          type: "mic_permission",
          title: "Microphone Access Denied",
          message: isVoiceOnly
            ? "Microphone access was denied in your browser. Allow microphone access in your browser address bar to continue this voice-only assessment."
            : "Microphone access was denied in your browser. Allow microphone access in your browser address bar, or type your answer instead.",
          actionText: "Retry Microphone",
          actionType: "retry_mic",
          fallbackText: isVoiceOnly ? null : "Type Your Answers",
          fallbackType: isVoiceOnly ? null : "switch_typed",
          canRetry: true,
        };
      }
      if (code === "not-found") {
        return {
          type: "mic_not_found",
          title: "No Microphone Detected",
          message: isVoiceOnly
            ? "No microphone device was found. Connect a microphone and check again to continue this voice-only assessment."
            : "No microphone device was found. Connect a microphone or continue with typed answers.",
          actionText: "Check Microphone Again",
          actionType: "retry_mic",
          fallbackText: isVoiceOnly ? null : "Type Your Answers",
          fallbackType: isVoiceOnly ? null : "switch_typed",
          canRetry: true,
        };
      }
      if (code === "not-supported") {
        return {
          type: "unsupported_browser",
          title: "Voice Not Supported",
          message: isVoiceOnly
            ? "Speech recognition is not supported in this browser. Please switch to Chrome or Edge for this voice-only assessment."
            : "Speech recognition is not supported in this browser. Please use Chrome or Edge for voice, or type your answers below.",
          actionText: isVoiceOnly ? null : "Continue with Typed Answers",
          actionType: isVoiceOnly ? null : "switch_typed",
          canRetry: false,
        };
      }
      if (code === "transcription-failed" || voiceAI.hasPendingTranscription) {
        return {
          type: "transcription_failed",
          title: "Transcription Failed",
          message: voiceAI.errorMessage || "Could not transcribe your speech. Your saved audio and any captured draft are preserved in this session.",
          actionText: voiceAI.hasPendingTranscription ? "Retry Saved Audio" : "Retry Microphone",
          actionType: voiceAI.hasPendingTranscription ? "retry_transcription" : "retry_mic",
          secondaryActionText: voiceAI.hasPendingTranscription ? "Retry Microphone" : null,
          secondaryActionType: voiceAI.hasPendingTranscription ? "retry_mic" : null,
          fallbackText: isVoiceOnly ? null : "Type Your Answers",
          fallbackType: isVoiceOnly ? null : "switch_typed",
          canRetry: true,
        };
      }
      if (code === "network" && reconnectAttempt >= 3) {
        return {
          type: "network",
          title: "Connection Lost",
          message: isVoiceOnly
            ? "Unable to reconnect after 3 attempts. Check your network connection and retry this voice-only assessment."
            : "Unable to reconnect after 3 attempts. Check your network connection and retry, or continue with typed answers.",
          actionText: "Retry Connection",
          actionType: "reconnect",
          fallbackText: isVoiceOnly ? null : "Type Your Answers",
          fallbackType: isVoiceOnly ? null : "switch_typed",
          canRetry: true,
        };
      }
      return {
        type: "voice_error",
        title: "Audio Issue",
        message: voiceAI.errorMessage || "Audio input encountered an issue.",
        actionText: voiceAI.hasPendingTranscription ? "Retry Saved Audio" : "Retry Microphone",
        actionType: voiceAI.hasPendingTranscription ? "retry_transcription" : "retry_mic",
        fallbackText: isVoiceOnly ? null : "Type Your Answers",
        fallbackType: isVoiceOnly ? null : "switch_typed",
        canRetry: true,
      };
    }
    if (questionSetAccessError) {
      return {
        type: "question_set_error",
        title: "Interview Set Error",
        message: questionSetAccessError,
        actionText: "Back to Lobby",
        actionType: "reset_lobby",
        canRetry: false,
      };
    }
    return null;
  }, [isOnline, isVoiceOnly, phase, voiceAI.state, voiceAI.errorMessage, voiceAI.errorCode, voiceAI.hasPendingTranscription, questionSetAccessError, reconnectAttempt]);

  const resumePendingSubmissionRef = useRef(null);

  const reconnectSession = useCallback(() => {
    try {
      logInterviewTelemetry("interview_reconnect_attempt", {
        phase,
        questionIndex: questionIndexRef.current,
        isOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        hasPendingSubmission: Boolean(pendingFollowUpRef.current),
      });
    } catch { /* empty */ }
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      isOnlineRef.current = false;
      updateLifecycle(INTERVIEW_LIFECYCLE.RECONNECTING, "manual_reconnect_waiting_network");
      return;
    }
    isOnlineRef.current = true;
    setIsOnline(true);
    if (voiceAI.resetError && !voiceAI.hasPendingTranscription) {
      voiceAI.resetError();
    }
    if (phase === "interview") {
      updateLifecycle(isPausedRef.current ? INTERVIEW_LIFECYCLE.PAUSED : INTERVIEW_LIFECYCLE.ACTIVE, "reconnected");
      if (pendingFollowUpRef.current) {
        resumePendingSubmissionRef.current?.();
        return;
      }
      if (voiceAI.hasPendingTranscription) {
        return;
      }
      if (!isPausedRef.current && !answerReview && !isSendingRef.current &&
        (awaitingAnswer || candidateTurnActiveRef.current) && !isListeningRef.current) {
        voiceAI.start({ initialTranscript: stateRefs.current.transcript });
      }
    }
  }, [answerReview, awaitingAnswer, phase, updateLifecycle, voiceAI]);

  const lastOnlineRef = useRef(isOnline);
  useEffect(() => {
    if (lastOnlineRef.current === isOnline) return;
    lastOnlineRef.current = isOnline;
    if (phase !== "interview") return;
    if (isOnline) {
      reconnectSession();
    } else {
      abortSpeculativeRef.current?.();
      if (isListeningRef.current) voiceAI.stop();
    }
  }, [isOnline, phase, reconnectSession, voiceAI]);

  const intelligence = useInterviewIntelligence({ getAuthHeaders });
  const isListening = voiceAI.state === "listening";

  const backchannel = useBackchannelPlayer({
    isListening,
    aiSpeaking,
    speakerMuted,
    persona: "friendly",
    gender: interviewerGender,
    enabled: false,
  });

  // Thinking sound effect when server analysis takes > 1.5s (Phase 8B)
  useEffect(() => {
    let thinkingTimer = null;
    if (loading && !speakerMuted) {
      thinkingTimer = setTimeout(() => {
        playThinkingSound(speakerMuted);
      }, 1500);
    }
    return () => {
      if (thinkingTimer) clearTimeout(thinkingTimer);
    };
  }, [loading, speakerMuted]);



  // Synchronize lifecycle state during active interview
  useEffect(() => {
    if (phase === "lobby") {
      updateLifecycle(questionSetAccessError ? INTERVIEW_LIFECYCLE.ERROR : INTERVIEW_LIFECYCLE.IDLE, "lobby_phase");
    } else if (phase === "connecting") {
      updateLifecycle(INTERVIEW_LIFECYCLE.STARTING, "connecting_phase");
    } else if (phase === "summary") {
      updateLifecycle(INTERVIEW_LIFECYCLE.ENDED, "summary_phase");
    } else if (phase === "interview") {
      if (!isOnline) {
        updateLifecycle(INTERVIEW_LIFECYCLE.RECONNECTING, "browser_offline");
      } else if (isPaused) {
        updateLifecycle(INTERVIEW_LIFECYCLE.PAUSED, "session_paused");
      } else if (voiceAI.state === "error" && (voiceAI.errorCode === "not-allowed" || voiceAI.errorCode === "not-found" || voiceAI.errorCode === "not-supported" || voiceAI.errorCode === "transcription-failed" || voiceAI.hasPendingTranscription)) {
        updateLifecycle(INTERVIEW_LIFECYCLE.ERROR, `fatal_voice_error_${voiceAI.errorCode || "transcription"}`);
      } else if (voiceAI.errorCode === "network" && !voiceAI.hasPendingTranscription) {
        updateLifecycle(
          reconnectAttempt >= 3 ? INTERVIEW_LIFECYCLE.ERROR : INTERVIEW_LIFECYCLE.RECONNECTING,
          reconnectAttempt >= 3 ? "reconnect_retries_exhausted" : "voice_network_retry"
        );
      } else {
        updateLifecycle(INTERVIEW_LIFECYCLE.ACTIVE, "active_interview");
      }
    }
  }, [phase, isOnline, isPaused, voiceAI.state, voiceAI.errorCode, voiceAI.hasPendingTranscription, questionSetAccessError, reconnectAttempt, updateLifecycle]);

  // Automatic exponential-backoff reconnect (max 3 retries: 1s, 2s, 4s)
  useEffect(() => {
    if (lifecycleState !== INTERVIEW_LIFECYCLE.RECONNECTING) {
      if (reconnectAttempt !== 0 && phase !== "interview") {
        setReconnectAttempt(0);
        return undefined;
      }
      if (
        reconnectAttempt !== 0 &&
        lifecycleState === INTERVIEW_LIFECYCLE.ACTIVE &&
        voiceAI.errorCode !== "network"
      ) {
        if (voiceAI.state === "listening") {
          setReconnectAttempt(0);
          return undefined;
        }
        const stabilityTimer = setTimeout(() => {
          setReconnectAttempt(0);
        }, 5000);
        return () => clearTimeout(stabilityTimer);
      }
      return undefined;
    }
    if (!isOnline || phase !== "interview") {
      return undefined;
    }
    if (reconnectAttempt >= 3) {
      updateLifecycle(INTERVIEW_LIFECYCLE.ERROR, "reconnect_retries_exhausted");
      return undefined;
    }
    const delayMs = 1000 * Math.pow(2, reconnectAttempt);
    const timer = setTimeout(() => {
      setReconnectAttempt((prev) => prev + 1);
      reconnectSession();
    }, delayMs);
    return () => clearTimeout(timer);
  }, [lifecycleState, isOnline, phase, reconnectAttempt, voiceAI.errorCode, voiceAI.state, reconnectSession, updateLifecycle]);

  // Keep the latest phase in a ref so async callbacks (TTS/handoff) see the
  // real phase instead of the value captured by an older render.
  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const isPausedRef = useRef(isPaused);
  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  const tabSwitchCountRef = useRef(0);
  const pasteCountRef = useRef(0);

  useEffect(() => {
    const handlePaste = () => {
      if (phaseRef.current === "interview") {
        pasteCountRef.current += 1;
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  // These callbacks are stable; depending on them (instead of the whole
  // `intelligence` object) avoids re-running effects on every score update.
  const { ingestTranscript, ingestAudioConfidence } = intelligence;

  useEffect(() => {
    isListeningRef.current = isListening;
  }, [isListening]);

  useEffect(() => {
    candidateTurnActiveRef.current = candidateTurnActive;
  }, [candidateTurnActive]);

  const startVoiceRecording = useCallback(
    (initialTranscript = stateRefs.current.transcript) => voiceAI.start({ initialTranscript }),
    [voiceAI],
  );
  const stopVoiceRecording = useCallback(() => voiceAI.stop(), [voiceAI]);

  // Clear the "your turn" cue as soon as either side becomes active again,
  // or when the microphone failed so the real error can be shown.
  useEffect(() => {
    if (isListening || aiSpeaking || voiceAI.state === "error") {
      setAwaitingAnswer(false);
    }
  }, [isListening, aiSpeaking, voiceAI.state]);

  useEffect(() => {
    // User mic is ONLY open when candidate's turn is active AND voice recognition is listening
    setMicOn(Boolean(candidateTurnActive && isListening));
  }, [candidateTurnActive, isListening]);

  useEffect(() => {
    if (voiceAI.interruptDetected) {
      setAiSpeaking(false);
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    }
  }, [voiceAI.interruptDetected]);

  const speakInterviewerText = useCallback(
    async (text, { isFirstQuestion = false } = {}) => {
      if (!text || speakerMuted) return;
      // Isolate mic: User mic is strictly closed and answer timer is paused while AI speaks
      setCandidateTurnActive(false);
      candidateTurnActiveRef.current = false;
      if (isListeningRef.current) stopVoiceRecording();
      setMicOn(false);

      if (realisticJitter && !isFirstQuestion) {
        const jitterMs = Math.floor(Math.random() * 500) + 500;
        await new Promise((r) => setTimeout(r, jitterMs));
      }
      // Show subtle preparing indicator only for follow-ups, never on the first question
      if (!isFirstQuestion) {
        setInterviewerStatus("Preparing response...");
      }
      try {
        const prosody = getMoodProsody(interviewerMood);
        const spokenText = typeof respellForTts === "function" ? respellForTts(text) : text;
        await voiceAI.speak(spokenText, {
          prosody,
          onStart: () => {
            // Audio is actually playing now — start lip-sync + speaking video
            setInterviewerStatus("");
            setAiSpeaking(true);
          },
          onEnd: () => { },
        });
      } finally {
        setAiSpeaking(false);
        setInterviewerStatus("");
      }
    },
    [voiceAI, speakerMuted, realisticJitter, interviewerMood, stopVoiceRecording],
  );

  const speakSequenceCancelledRef = useRef(false);
  const speakSequence = useCallback(
    async (segments, { pauseMs = 150, onStart } = {}) => {
      if (!segments || segments.length === 0 || speakerMuted || speakSequenceCancelledRef.current) return;
      const cleanSegments = (segments || []).map((s) =>
        typeof s === "string" && typeof respellForTts === "function" ? respellForTts(s) : s
      );
      const prosody = getMoodProsody(interviewerMood);
      // Don't set aiSpeaking here — let voiceAI.speak's onStart fire it when audio plays
      let started = false;
      const handlePlaybackStart = () => {
        if (!started) {
          started = true;
          recordTurnEvent(questionIndexRef.current, "audio_playback_started", { segmentsCount: cleanSegments.length });
          onStart?.();
        }
        setAiSpeaking(true);
      };
      try {
        if (typeof voiceAI.speakGaplessSequence === "function") {
          await voiceAI.speakGaplessSequence(cleanSegments, {
            prosody,
            onStart: handlePlaybackStart,
          });
        } else {
          for (let i = 0; i < cleanSegments.length; i++) {
            if (speakSequenceCancelledRef.current) break;
            const text = cleanSegments[i];
            if (!text || !text.trim()) continue;
            await voiceAI.speak(text, {
              prosody,
              onStart: handlePlaybackStart,
              onEnd: () => { },
            });
            if (speakSequenceCancelledRef.current) break;
            if (i < cleanSegments.length - 1 && pauseMs > 0) {
              await new Promise((r) => setTimeout(r, pauseMs));
            }
            if (speakSequenceCancelledRef.current) break;
          }
        }
      } finally {
        setAiSpeaking(false);
      }
    },
    [voiceAI, speakerMuted, interviewerMood],
  );

  const handoffToCandidate = useCallback(() => {
    if (!isPausedRef.current && phaseRef.current === "interview") {
      voiceAI.closeAnswerResumeWindow?.();
      setTranscript("");
      // Prompt user immediately and give a clear auditory cue
      setAwaitingAnswer(true);
      playTurnChime(speakerMuted);

      // Cancel any lingering speechSynthesis before starting recognition.
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        setTimeout(() => {
          if ("speechSynthesis" in window) window.speechSynthesis.cancel();
        }, 150);
      }

      // Snappy handoff: 250ms settles audio pipeline without echo
      setTimeout(() => {
        if (!isSendingRef.current && phaseRef.current === "interview" && !isPausedRef.current) {
          setCandidateTurnActive(true);
          candidateTurnActiveRef.current = true;
          setQuestionElapsed(0);
          startVoiceRecording("");
          // Safety retry if SpeechRecognition took longer to start
          setTimeout(() => {
            if (!isListeningRef.current && !isSendingRef.current && phaseRef.current === "interview" && !isPausedRef.current) {
              console.log("[handoffToCandidate] Retry #1 starting voice recording");
              startVoiceRecording("");
            }
          }, 800);
        }
      }, 250);
    }
  }, [setTranscript, startVoiceRecording, speakerMuted, voiceAI]);

  const restoreCandidateTurn = useCallback((draft) => {
    const capturedText = typeof draft === "string" ? draft : "";
    if (!capturedText.trim()) {
      setAnswerReview(false);
      handoffToCandidate();
      return;
    }
    setAwaitingAnswer(false);
    setTranscript(capturedText);
    setAnswerReview(true);
  }, [handoffToCandidate, setTranscript]);

  const handleEmptyTranscript = useCallback(async () => {
    if (phaseRef.current !== "interview" || isPausedRef.current) return;
    emptyTranscriptCountRef.current += 1;
    const count = emptyTranscriptCountRef.current;
    if (count === 1) {
      const promptText = "I didn't catch that, could you repeat?";
      setInterviewerStatus(promptText);
      await speakInterviewerText(promptText);
      setInterviewerStatus("");
      handoffToCandidate();
    } else if (count === 2) {
      const promptText = "I still couldn't catch that. Feel free to type your answer in the chat box if your microphone isn't working.";
      setInterviewerStatus(promptText);
      setChatOpen(true);
      await speakInterviewerText(promptText);
      setInterviewerStatus("");
      handoffToCandidate();
    } else {
      // Empty-transcript loop ends with "Session paused, tap to resume"
      emptyTranscriptCountRef.current = 0;
      setIsPaused(true);
      isPausedRef.current = true;
      voiceHookRef.current?.stopVoiceRecording?.();
      setInterviewerStatus("Session paused, tap to resume");
    }
  }, [speakInterviewerText, handoffToCandidate]);
  handleEmptyTranscriptRef.current = handleEmptyTranscript;

  // Once speech is actively detected or transcribed, dismiss the 'Your turn' cue smoothly
  useEffect(() => {
    if (awaitingAnswer && (voiceAI.inputActive || voiceAI.interimText || transcript)) {
      setAwaitingAnswer(false);
    }
  }, [awaitingAnswer, voiceAI.inputActive, voiceAI.interimText, transcript]);

  const [chatOpen, setChatOpen] = useState(false);
  const [conversation, setConversationRaw] = useState([]);
  const conversationRef = useRef([]);
  const setConversation = useCallback((updater) => {
    setConversationRaw((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      conversationRef.current = Array.isArray(next) ? next : [];
      if (stateRefs.current) {
        stateRefs.current.conversation = conversationRef.current;
      }
      return conversationRef.current;
    });
  }, []);
  const upsertTurnFeedback = useCallback((feedbackItem) => {
    if (!feedbackItem) return;
    const tid = feedbackItem.turnId;
    if (tid != null && cancelledTurnIdsRef.current.has(tid)) return;
    setConversation((prev) => {
      const list = Array.isArray(prev) ? prev : [];
      if (tid != null) {
        const existingIdx = list.findIndex((m) => m.role === "feedback" && m.turnId === tid);
        if (existingIdx !== -1) {
          const updated = [...list];
          updated[existingIdx] = { ...updated[existingIdx], ...feedbackItem };
          return updated;
        }
        const candIdx = list.findIndex((m) => m.role === "candidate" && m.turnId === tid);
        if (candIdx !== -1) {
          const updated = [...list];
          updated.splice(candIdx + 1, 0, feedbackItem);
          return updated;
        }
      }
      return [...list, feedbackItem];
    });
  }, [setConversation]);
  const [userInput, setUserInput] = useState("");
  const chatEndRef = useRef(null);
  const [interviewerStatus, setInterviewerStatus] = useState("");
  const [silenceStage, setSilenceStage] = useState(0);
  const silenceStageTimerRef = useRef(null);


  const stateRefs = useRef({
    userInput: "",
    transcript: "",
    code: "",
    language: "python",
    conversation: [],
  });
  useEffect(() => {
    stateRefs.current = {
      userInput,
      transcript,
      code,
      language,
      conversation: conversationRef.current,
    };
  }, [userInput, transcript, code, language, conversation]);

  useEffect(() => {
    if (transcript && transcript.trim().length > 0) {
      ingestTranscript(transcript);
    }
  }, [transcript, ingestTranscript]);

  useEffect(() => {
    if (voiceAI.inputLevel > 0) {
      lastSpeechTimestampRef.current = Date.now();
      ingestAudioConfidence(voiceAI.inputLevel);
    }
  }, [voiceAI.inputLevel, ingestAudioConfidence]);

  const [notes, setNotes] = useState("");
  const [savedSession, setSavedSession] = useState(null);
  const checkpointKeyRef = useRef(null);
  const checkpointVersionRef = useRef(0);
  const checkpointTimerRef = useRef(null);


  useEffect(() => {
    const checkpointIdKey = getAccountStorageKey("interview-session:key", accountUserId) || `${AI_INTERVIEW_SESSION_KEY}:key`;
    const storedKey = readDraft(checkpointIdKey, accountUserId);
    const generatedKey = storedKey || (
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `interview-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    );
    checkpointKeyRef.current = generatedKey;
    writeDraft(checkpointIdKey, accountUserId, generatedKey);

    let cancelled = false;
    if (accountUserId) {
      authFetch(`/api/company-interview/checkpoints/${generatedKey}`)
        .then((response) => response.ok ? response.json() : null)
        .then((data) => {
          const checkpoint = data?.checkpoint;
          if (!cancelled && checkpoint?.payload) {
            checkpointVersionRef.current = checkpoint.version || 0;
            setSavedSession((current) => {
              if (current?.timestamp && current.timestamp >= Date.parse(checkpoint.updated_at || 0)) return current;
              return checkpoint.payload;
            });
          }
        })
        .catch(() => { });
    }

    return () => {
      cancelled = true;
      if (checkpointTimerRef.current) clearTimeout(checkpointTimerRef.current);
    };
  }, [accountUserId]);

  // ─── SessionStorage State Recovery: Preserves active attemptId, questionIndex, and reconnects on refresh ───
  useEffect(() => {
    if (sessionRecoveredRef.current || authLoading || phaseRef.current !== "lobby") return;
    try {
      if (typeof window === "undefined" || !window.sessionStorage) return;
      const storageKey = questionSetCode
        ? `${AI_ACTIVE_SESSION_STORAGE_KEY}_${questionSetCode}`
        : AI_ACTIVE_SESSION_STORAGE_KEY;
      let raw = window.sessionStorage.getItem(storageKey);
      if (!raw && questionSetCode) {
        raw = window.sessionStorage.getItem(AI_ACTIVE_SESSION_STORAGE_KEY);
      }
      if (raw) {
        const active = JSON.parse(raw);
        const isFresh = Boolean(active && active.timestamp && (Date.now() - active.timestamp < 3 * 60 * 60 * 1000));
        const matchesInterview = (active?.questionSetCode || null) === (questionSetCode || null);
        const matchesOwner = active?.userId === undefined || active.userId === (accountUserId || null);
        if (active && active.isActive && isFresh && matchesInterview && matchesOwner) {
          sessionRecoveredRef.current = true;
          setIsSessionRecovered(true);

          if (active.attemptId) {
            customAttemptIdRef.current = active.attemptId;
          }
          if (active.questionIndex !== undefined) {
            setQuestionIndex(active.questionIndex);
            questionIndexRef.current = active.questionIndex;
          }
          if (active.currentQuestion) {
            setCurrentQuestion(active.currentQuestion);
          }
          if (active.totalQuestions) {
            setTotalQuestions(active.totalQuestions);
          }
          if (Array.isArray(active.conversation) && active.conversation.length > 0) {
            setConversation(active.conversation);
          }
          if (active.elapsed) {
            setElapsed(active.elapsed);
          }
          if (active.interviewType) {
            setInterviewType(active.interviewType);
          }
          if (active.interviewerGender) {
            setInterviewerGender(active.interviewerGender);
          }
          if (active.code) {
            setCode(active.code);
          }
          if (active.language) {
            setLanguage(active.language);
          }
          if (active.notes) {
            setNotes(active.notes);
          }
          if (active.stagePlan) {
            setStagePlan(active.stagePlan);
          }
          if (active.stageLabel) {
            setStageLabel(active.stageLabel);
          }
          if (Array.isArray(active.questionBank)) {
            questionBankIdsRef.current = active.questionBank;
          }
          if (active.currentQuestionId) {
            currentQuestionIdRef.current = active.currentQuestionId;
          }
          if (active.sessionKey) {
            checkpointKeyRef.current = active.sessionKey;
          }

          setPhase("interview");
          phaseRef.current = "interview";
          updateLifecycle(INTERVIEW_LIFECYCLE.ACTIVE, "session_recovered");

          restoreCandidateTurn(active.currentQuestion && active.pendingTranscript);
        }
      }
    } catch (e) {
      console.warn("Failed to recover session from sessionStorage:", e);
    }
  }, [_user?.id, authLoading, questionSetCode, restoreCandidateTurn, updateLifecycle]);

  useEffect(() => {
    const checkpointDraftKey = getAccountStorageKey("interview-session:draft", accountUserId) || AI_INTERVIEW_SESSION_KEY;
    setSavedSession(null);
    try {
      const raw = readDraft(checkpointDraftKey, accountUserId);
      if (raw) {
        const session = JSON.parse(raw);
        if (
          session.timestamp &&
          Date.now() - session.timestamp < 2 * 60 * 60 * 1000
        ) {
          setSavedSession(session);
        } else {
          removeDraft(checkpointDraftKey, accountUserId);
        }
      }
    } catch {
      removeDraft(checkpointDraftKey, accountUserId);
    }
  }, [accountUserId]);

  useEffect(() => {
    if (phase !== "interview" || conversation.length === 0) return;
    try {
      // AI6: Cap checkpoint conversation to the most recent 50 turns to prevent localStorage bloat and quota exhaustion
      const MAX_CHECKPOINT_TURNS = 50;
      const checkpointConversation = conversation.length > MAX_CHECKPOINT_TURNS
        ? conversation.slice(-MAX_CHECKPOINT_TURNS)
        : conversation;

      const checkpointDraftKey = getAccountStorageKey("interview-session:draft", accountUserId) || AI_INTERVIEW_SESSION_KEY;
      writeDraft(
        checkpointDraftKey,
        accountUserId,
        JSON.stringify({
          conversation: checkpointConversation,
          questionIndex,
          currentQuestion,
          elapsed,
          totalQuestions,
          interviewType,
          interviewerGender,
          code: typeof code === 'string' ? code.slice(0, 50000) : code,
          language,
          notes: typeof notes === 'string' ? notes.slice(0, 10000) : notes,
          sessionKey: checkpointKeyRef.current,
          timestamp: Date.now(),
        }),
      );

      // AI-Active: Persist active interview state to sessionStorage for seamless refresh/reload recovery
      if (typeof window !== "undefined" && window.sessionStorage) {
        const activeSessionData = {
          attemptId: customAttemptIdRef.current,
          userId: _user?.id || null,
          questionIndex,
          currentQuestion,
          elapsed,
          totalQuestions,
          conversation: checkpointConversation,
          pendingTranscript: candidateTurnActive || answerReview ? transcript.slice(0, 10000) : "",
          interviewType,
          interviewerGender,
          code: typeof code === 'string' ? code.slice(0, 50000) : code,
          language,
          notes: typeof notes === 'string' ? notes.slice(0, 10000) : notes,
          stagePlan,
          stageLabel,
          questionSetCode: questionSetCode || undefined,
          questionBank: questionBankIdsRef.current,
          currentQuestionId: currentQuestionIdRef.current,
          sessionKey: checkpointKeyRef.current,
          timestamp: Date.now(),
          isActive: true,
        };
        window.sessionStorage.setItem(
          AI_ACTIVE_SESSION_STORAGE_KEY,
          JSON.stringify(activeSessionData),
        );
        if (questionSetCode) {
          window.sessionStorage.setItem(
            `${AI_ACTIVE_SESSION_STORAGE_KEY}_${questionSetCode}`,
            JSON.stringify(activeSessionData),
          );
        }
      }

      if (_user?.id && checkpointKeyRef.current) {
        const payload = {
          conversation: checkpointConversation,
          questionIndex,
          currentQuestion,
          elapsed,
          totalQuestions,
          interviewType,
          interviewerGender,
          code: typeof code === 'string' ? code.slice(0, 50000) : code,
          language,
          notes: typeof notes === 'string' ? notes.slice(0, 10000) : notes,
          timestamp: Date.now(),
        };
        const version = checkpointVersionRef.current + 1;
        checkpointVersionRef.current = version;
        if (checkpointTimerRef.current) clearTimeout(checkpointTimerRef.current);
        checkpointTimerRef.current = setTimeout(() => {
          authFetch(`/api/company-interview/checkpoints/${checkpointKeyRef.current}`, {
            method: "PUT",
            body: JSON.stringify({ payload, version }),
          }).catch(() => { });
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
    _user?.id,
  ]);

  const clearSavedSession = useCallback(() => {
    setSavedSession(null);
    try {
      removeDraft(getAccountStorageKey("interview-session:draft", accountUserId) || AI_INTERVIEW_SESSION_KEY, accountUserId);
      removeDraft(getAccountStorageKey("interview-session:key", accountUserId) || `${AI_INTERVIEW_SESSION_KEY}:key`, accountUserId);
      window.localStorage.removeItem(AI_INTERVIEW_SESSION_KEY);
      window.localStorage.removeItem(`${AI_INTERVIEW_SESSION_KEY}:key`);
      window.sessionStorage.removeItem("preploop_active_transcript");
      window.sessionStorage.removeItem(AI_ACTIVE_SESSION_STORAGE_KEY);
      if (questionSetCode) {
        window.sessionStorage.removeItem(`${AI_ACTIVE_SESSION_STORAGE_KEY}_${questionSetCode}`);
      }
      if (checkpointTimerRef.current) clearTimeout(checkpointTimerRef.current);
      if (accountUserId && checkpointKeyRef.current) {
        authFetch(`/api/company-interview/checkpoints/${checkpointKeyRef.current}`, {
          method: "DELETE",
        }).catch(() => { });
      }
    } catch { /* empty */ }
  }, [accountUserId, questionSetCode]);

  const handleSessionErrorAction = useCallback((actionType) => {
    if (actionType === "reconnect") {
      setReconnectAttempt(0);
      reconnectSession();
    } else if (actionType === "retry_mic") {
      setReconnectAttempt(0);
      voiceAI.resetError?.();
      startVoiceRecording();
    } else if (actionType === "retry_transcription") {
      voiceAI.retryTranscription?.();
    } else if (actionType === "switch_typed") {
      if (isVoiceOnly) return;
      voiceAI.stop();
      voiceAI.resetError?.();
      setAnswerReview(true);
    } else if (actionType === "reset_lobby") {
      phaseRef.current = "lobby";
      clearSavedSession();
      setTranscript("");
      setAnswerReview(false);
      setPhase("lobby");
      updateLifecycle(INTERVIEW_LIFECYCLE.IDLE, "reset_to_lobby");
    }
  }, [clearSavedSession, isVoiceOnly, reconnectSession, setTranscript, startVoiceRecording, updateLifecycle, voiceAI]);

  const restoreSession = useCallback((session) => {
    if (session.attemptId) {
      customAttemptIdRef.current = session.attemptId;
    }
    setConversation(session.conversation || []);
    setQuestionIndex(session.questionIndex || 1);
    setCurrentQuestion(session.currentQuestion || "");
    setElapsed(session.elapsed || 0);
    setTotalQuestions(session.totalQuestions || 6);
    setInterviewType(session.interviewType || "technical");
    setInterviewerGender(session.interviewerGender || "male");
    setCode(session.code || BOILERPLATE.python);
    setLanguage(session.language || "python");
    setNotes(session.notes || "");
    setSavedSession(null);
    setLoading(false);
    setPhase("interview");
    phaseRef.current = "interview";
    updateLifecycle(INTERVIEW_LIFECYCLE.ACTIVE, "session_restored");
    restoreCandidateTurn(session.pendingTranscript || session.transcript);
  }, [restoreCandidateTurn, updateLifecycle]);

  const questionIndexRef = useRef(1);
  useEffect(() => {
    questionIndexRef.current = questionIndex;
    setNeedAMomentCount(0);
    setCheckInActive(false);
    setWrapUpWarning(false);
  }, [questionIndex]);

  const [setupStep, setSetupStep] = useState(0);
  const [experienceLevel, setExperienceLevel] = useState(initialExperience);
  const [targetRole, setTargetRole] = useState(initialRole);
  const [targetCompany, setTargetCompany] = useState(initialCompany);

  const updateTargetRole = useCallback((val) => {
    setTargetRole((prev) => {
      const next = typeof val === "function" ? val(prev) : val;
      if (next) {
        const key = getAccountStorageKey("last-role", accountUserId);
        if (key) writeDraft(key, accountUserId, next);
      }
      return next;
    });
  }, [accountUserId]);

  const updateTargetCompany = useCallback((val) => {
    setTargetCompany((prev) => {
      const next = typeof val === "function" ? val(prev) : val;
      if (next) {
        const key = getAccountStorageKey("last-company", accountUserId);
        if (key) writeDraft(key, accountUserId, next);
      }
      return next;
    });
  }, [accountUserId]);
  const [companySearch, setCompanySearch] = useState("");
  const [companyTab, setCompanyTab] = useState("all");
  const [resumeFile, setResumeFile] = useState(null);
  const [activeResumeContext, setActiveResumeContext] = useState(() => {
    if (typeof window === "undefined") return null;
    try {
      const raw = sessionStorage.getItem("preploop_resume_context");
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [resumeParseError, setResumeParseError] = useState(null);

  const clearResumeContext = useCallback(() => {
    setActiveResumeContext(null);
    setResumeFile(null);
    try {
      sessionStorage.removeItem("preploop_resume_context");
    } catch { }
  }, []);

  const abortSpeculative = useCallback(() => {
    if (speculativeAbortControllerRef.current) {
      speculativeAbortControllerRef.current.abort();
      speculativeAbortControllerRef.current = null;
      speculativeDiscardsRef.current += 1;
    }
    speculativeFastReplyRef.current = null;
    speculativePromiseRef.current = null;
  }, []);
  abortSpeculativeRef.current = abortSpeculative;

  const handleSpeculativeCandidateAnswer = useCallback((textSoFar) => {
    if (!textSoFar || textSoFar.length < 15) return;
    // Skip speculative prefetch in Lite, Minimal, and Waitlist degradation modes to preserve zero-cost token budget
    if (!speculationAllowed || degradationMode === "lite" || degradationMode === "minimal" || degradationMode === "waitlist") {
      return;
    }
    const cleanText = textSoFar.trim();
    if (speculativeFastReplyRef.current?.answer === cleanText) return;
    if (isSendingRef.current || speakSequenceCancelledRef.current) return;

    if (speculativeAbortControllerRef.current) {
      speculativeAbortControllerRef.current.abort();
      speculativeAbortControllerRef.current = null;
      speculativeDiscardsRef.current += 1;
    }

    const controller = new AbortController();
    speculativeAbortControllerRef.current = controller;

    const resolvedStage = STAGE_API_MAP[interviewType] || "Technical";
    const resolvedCompany = targetCompany || "Google";
    const resolvedRole = targetRole || "Software Engineer";

    const payload = {
      previousQuestion: currentQuestion,
      userAnswer: cleanText,
      questionNumber: questionIndexRef.current + 1,
      totalQuestions,
      company: resolvedCompany,
      role: resolvedRole,
      stage: resolvedStage,
      lastScore: latestCompletedScoreRef.current,
      cumulativeScores: completedScoresRef.current,
    };

    speculativePromiseRef.current = authFetch("/api/company-interview/fast-reply", {
      method: "POST",
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (controller.signal.aborted) return null;
        if (res && res.ok) {
          const resData = await res.json();
          if (!controller.signal.aborted) {
            speculativeFastReplyRef.current = { answer: cleanText, data: resData, timestamp: Date.now() };
            return resData;
          }
        }
        return null;
      })
      .catch((err) => {
        if (err.name !== "AbortError") {
          console.warn("[Interview Speculative] Prefetch aborted or failed:", err.message);
        }
        return null;
      });
  }, [currentQuestion, totalQuestions, interviewType, targetCompany, targetRole]);
  handleSpeculativeCandidateAnswerRef.current = handleSpeculativeCandidateAnswer;

  useEffect(() => {
    if (sessionRecoveredRef.current || phase === 'interview') return;
    setTotalQuestions(13);
  }, [experienceLevel, phase]);

  const [resultTab, setResultTab] = useState("overview");
  const [analysisResult, setAnalysisResult] = useState(null);
  const [expandedMoment, setExpandedMoment] = useState(null);

  const [captionsOn, setCaptionsOn] = useState(true);
  const [workspacePanelOpen, setWorkspacePanelOpen] = useState(true);
  const [workspaceDropdownOpen, setWorkspaceDropdownOpen] = useState(false);

  const logAPIError = useCallback(
    (endpoint, stage, error, payload = {}) => {
      const errorContext = {
        timestamp: new Date().toISOString(),
        endpoint,
        stage,
        questionIndex: questionIndexRef.current,
        totalQuestions,
        phase,
        userAgent:
          typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
      };
      if (error instanceof Response) {
        errorContext.statusCode = error.status;
        errorContext.statusText = error.statusText;
      } else if (error instanceof Error) {
        errorContext.errorMessage = error.message;
        errorContext.stack = error.stack;
      }
      console.error(`[AI Interview API Error] ${stage}:`, {
        ...errorContext,
        payloadKeys: Object.keys(payload),
      });
    },
    [totalQuestions, phase],
  );

  const createHttpError = useCallback((status, statusText = "") => {
    const error = new Error(
      `HTTP ${status}: ${statusText || "Request failed"}`,
    );
    error.name = "HttpError";
    error.status = status;
    return error;
  }, []);

  const getHttpStatus = useCallback((error) => {
    if (typeof Response !== "undefined" && error instanceof Response)
      return error.status;
    if (error && typeof error.status === "number") return error.status;
    if (error && typeof error.message === "string") {
      const match = error.message.match(/^HTTP\s+(\d{3})/);
      if (match) return Number(match[1]);
    }
    return null;
  }, []);

  const streamRef = useRef(null);
  const interviewerSpeakingVideoRef = useRef(null);
  const interviewerListeningVideoRef = useRef(null);
  const interviewerPlaybackRef = useRef({ speaking: 0, listening: 0 });
  const interviewerTargetModeRef = useRef("listening");
  const videoRef = useRef(null);
  const analysisRequestIdRef = useRef(0);
  const proctoringSnapshotsRef = useRef([]);

  const captureProctoringSnapshot = useCallback((trigger = "checkpoint") => {
    try {
      if (typeof document === "undefined") return null;
      const videoEl = videoRef.current;
      if (!videoEl || !videoEl.videoWidth || !videoEl.videoHeight) return null;
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 120;
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(videoEl, 0, 0, 160, 120);
      const thumbnail = canvas.toDataURL("image/jpeg", 0.45);
      const snapshot = {
        trigger,
        timestamp: new Date().toISOString(),
        thumbnail,
      };
      if (proctoringSnapshotsRef.current.length < 5) {
        proctoringSnapshotsRef.current.push(snapshot);
      }
      return snapshot;
    } catch {
      return null;
    }
  }, []);

  const generateAnalysis = useCallback(async () => {
    const flushTimeoutMs = Math.max(0, Number(options?.evalFlushTimeoutMs ?? 5000));
    // Flush any pending evaluations within a bounded timeout so the report always opens.
    if (pendingEvalsRef.current && pendingEvalsRef.current.length > 0) {
      const itemsToFlush = [...pendingEvalsRef.current];
      const promises = itemsToFlush.map((item) => item.promise || item);
      let timeoutHandle = null;
      const timeoutPromise = new Promise((resolve) => {
        timeoutHandle = setTimeout(() => resolve("timeout"), flushTimeoutMs);
      });

      const raceResult = await Promise.race([
        Promise.allSettled(promises).then(() => "settled"),
        timeoutPromise,
      ]);
      if (timeoutHandle) clearTimeout(timeoutHandle);

      if (raceResult === "timeout") {
        console.warn("[Interview] Pending eval flush timed out; marking remaining turns not_scored.");
        for (const item of itemsToFlush) {
          try {
            item?.controller?.abort?.();
          } catch { /* no-op */ }
        }
      }

      // Mark any still-unscored turn as "not scored" (or skipped if skipped)
      const latestConv = conversationRef.current || [];
      const scoredTurns = new Set(
        latestConv
          .filter(
            (m) =>
              m.role === "feedback" &&
              (m.isSkipped || m.isUnscored || (typeof m.score === "number" && Number.isFinite(m.score))),
          )
          .map((m) => m.turnId),
      );
      const skippedTurns = new Set(
        latestConv
          .filter((m) => m.role === "candidate" && m.isSkipped)
          .map((m) => m.turnId),
      );

      for (const item of itemsToFlush) {
        if (item.id && !scoredTurns.has(item.id) && !cancelledTurnIdsRef.current.has(item.id)) {
          const isSkipped = skippedTurns.has(item.id);
          upsertTurnFeedback({
            role: "feedback",
            turnId: item.id,
            score: null,
            isSkipped,
            isUnscored: !isSkipped,
            status: isSkipped ? "skipped" : "not_scored",
            content: isSkipped
              ? "Question skipped — excluded from confirmed score."
              : "Turn evaluation timed out (not scored).",
            strengths: [],
            improvements: [],
            timestamp: Date.now(),
          });
        }
      }
      pendingEvalsRef.current = [];
      pendingEvalPromiseRef.current = null;
    }

    const latestConversation = conversationRef.current || conversation || [];
    // Ignore a late response from an evaluation for a previous interview.
    const requestId = ++analysisRequestIdRef.current;
    const totalMessages = latestConversation.length;
    const userMessages = latestConversation.filter((m) => m.role === "candidate");
    const confirmedSessionScores = latestConversation
      .filter(
        (m) =>
          m.role === "feedback" &&
          typeof m.score === "number" &&
          Number.isFinite(m.score) &&
          !m.isEstimated &&
          !m.isSkipped &&
          !m.isUnscored &&
          m.status !== "not_scored",
      )
      .map((m) => m.score);

    const statsObj = {
      duration: formatTime(elapsed),
      questionsAnswered: userMessages.length,
      totalMessages,
      linesOfCode: lineCount,
      language,
      pauseTime:
        totalPauseTime > 0
          ? formatTime(Math.round(totalPauseTime / 1000))
          : null,
    };

    const CATEGORY_ICONS = {
      Communication: { color: "#818cf8" },
      "Technical Skills": { color: "#22d3ee" },
      "Problem Solving": { color: "#a78bfa" },
      "Code Quality": { color: "#34d399" },
      "Culture Fit": { color: "#34d399" },
    };

    setAnalysisLoading(true);
    try {
      const res = await authFetch("/api/company-interview/evaluate", {
        method: "POST",
        body: JSON.stringify({
          conversation: latestConversation.map((m) => ({
            role: m.role,
            turnId: m.turnId ?? null,
            content: m.content,
            score: m.score,
            isEstimated: Boolean(m.isEstimated),
            isSkipped: Boolean(m.isSkipped),
            isUnscored: Boolean(m.isUnscored || m.status === "not_scored"),
            status: m.status || null,
            question: m.question || null,
            questionNumber: m.questionNumber ?? null,
            questionId: m.questionId || null,
            stage: m.stage || null,
            strengths: m.strengths,
            improvements: m.improvements,
            questionSource: m.questionSource,
            questionMeta: m.questionMeta,
            timestamp: m.timestamp,
          })),
          company: targetCompany || "General",
          role: targetRole || "Software Engineer",
          stage: interviewType,
          focusArea: focusArea || undefined,
          sessionScores: confirmedSessionScores,
        }),
      });
      const data = await res.json();
      if (requestId !== analysisRequestIdRef.current) return;
      if (data && typeof data === "object" && !data.error) {
        const isAi = Boolean(data.aiGenerated) && !data.fallback;
        const hasOverall = data.overallScore !== null && data.overallScore !== undefined && Number.isFinite(Number(data.overallScore));
        const score10 = hasOverall ? Math.round((Number(data.overallScore) / 10) * 10) / 10 : null;
        const toCat10 = (rawVal) => (
          rawVal !== null && rawVal !== undefined && Number.isFinite(Number(rawVal))
            ? Math.round((Number(rawVal) / 10) * 10) / 10
            : null
        );
        const cats = data.categoryScores ? [
          { name: "Technical Skills", score: toCat10(data.categoryScores.technicalSkills) },
          { name: "Communication", score: toCat10(data.categoryScores.communication) },
          { name: "Problem Solving", score: toCat10(data.categoryScores.problemSolving) },
          { name: "Culture Fit", score: toCat10(data.categoryScores.cultureFit) },
        ] : (data.categories || []);

        const normalizedBreakdown = (data.questionBreakdown || []).map((q) => {
          const hasQScore = q.score !== null && q.score !== undefined && Number.isFinite(Number(q.score));
          return {
            ...q,
            score: hasQScore ? Number(q.score) : null,
            scoreEstimate: hasQScore ? Math.round((Number(q.score) / 10) * 10) / 10 : null,
          };
        });

        setAnalysisResult({
          ...data,
          overallScore: score10,
          perQuestionBreakdown: normalizedBreakdown,
          categories: cats.map((cat) => ({
            ...cat,
            icon: cat.name,
            color: CATEGORY_ICONS[cat.name]?.color || "#818cf8",
          })),
          performanceColor:
            score10 === null
              ? "#64748b"
              : score10 >= 7
                ? "#22c55e"
                : score10 >= 5
                  ? "#f59e0b"
                  : score10 >= 3
                    ? "#f97316"
                    : "#ef4444",
          stats: statsObj,
          aiGenerated: isAi,
          analysisMode: data.analysisMode || (isAi ? "ai" : "heuristic"),
          analysisUnavailable: false,
        });
        setAnalysisLoading(false);
        return;
      }
    } catch (err) {
      console.warn("AI analysis failed, using local fallback:", err.message);
    }

    // A newer interview started while this request was in flight.
    if (requestId !== analysisRequestIdRef.current) return;

    const keyMoments = [];
    latestConversation.forEach((msg, idx) => {
      const text = msg.content || msg.text || "";
      if (msg.role === "interviewer" && text.length > 50 && idx < 3)
        keyMoments.push({
          type: "question",
          text: text.substring(0, 120) + "...",
          time: formatTime(
            Math.round((elapsed / Math.max(totalMessages, 1)) * idx),
          ),
        });
      if (msg.role === "candidate" && text.length > 80)
        keyMoments.push({
          type: "answer",
          text: text.substring(0, 120) + "...",
          time: formatTime(
            Math.round((elapsed / Math.max(totalMessages, 1)) * idx),
          ),
        });
    });

    const candidateAnswers = latestConversation.filter((m) => m.role === "candidate");
    const feedbackByTurnId = new Map(
      latestConversation
        .filter((m) => m.role === "feedback" && m.turnId != null)
        .map((m) => [m.turnId, m]),
    );
    const localBreakdown = candidateAnswers.map((ans, idx) => {
      const fb = ans.turnId != null ? feedbackByTurnId.get(ans.turnId) : null;
      const isSkipped = Boolean(ans.isSkipped || fb?.isSkipped || fb?.status === "skipped");
      const isUnscored = Boolean(!isSkipped && (fb?.isUnscored || fb?.status === "not_scored" || !fb || fb.score === null || fb.score === undefined));
      const isEstimated = Boolean(!isSkipped && !isUnscored && fb?.isEstimated);
      const rawScore = !isSkipped && !isUnscored && typeof fb?.score === "number" && Number.isFinite(fb.score)
        ? fb.score
        : null;
      return {
        questionNumber: ans.questionNumber || idx + 1,
        turnId: ans.turnId ?? null,
        question: ans.question || `Question ${idx + 1}`,
        userAnswer: ans.content || "",
        score: rawScore,
        scoreEstimate: rawScore !== null ? Math.round((rawScore / 10) * 10) / 10 : null,
        isSkipped,
        isEstimated,
        isUnscored,
        status: isSkipped ? "skipped" : isUnscored ? "not_scored" : (isEstimated ? "estimated" : "scored"),
        feedback: fb?.content || (isSkipped ? "Skipped — excluded from confirmed score." : isUnscored ? "Turn evaluation timed out (not scored)." : "Answer recorded."),
        strengths: fb?.strengths || [],
        improvements: fb?.improvements || [],
      };
    });

    const confirmedTurnScores = localBreakdown
      .filter((b) => !b.isSkipped && !b.isEstimated && !b.isUnscored && typeof b.score === "number")
      .map((b) => b.score);
    const hasExplicitNotScored = latestConversation.some(
      (m) => m.role === "feedback" && (m.isUnscored || m.status === "not_scored"),
    );
    const hasExplicitEstimated = latestConversation.some(
      (m) => m.role === "feedback" && (m.isEstimated || m.status === "estimated"),
    );
    const answeredCount = candidateAnswers.filter((m) => !m.isSkipped).length;
    const avgWordCount = answeredCount > 0
      ? Math.round(
        candidateAnswers
          .filter((m) => !m.isSkipped)
          .reduce((sum, m) => sum + (m.content || "").split(/\s+/).filter(Boolean).length, 0) / answeredCount,
      )
      : 0;

    const useHeuristicEstimate =
      confirmedTurnScores.length === 0 &&
      answeredCount > 0 &&
      !hasExplicitNotScored &&
      !hasExplicitEstimated;
    const commScore = Math.min(10, Math.max(4, Math.round((avgWordCount > 40 ? 8 : avgWordCount > 20 ? 6.5 : 5) * 10) / 10));
    const techScore = Math.min(10, Math.max(4, Math.round((lineCount > 10 ? 8 : lineCount > 1 ? 6.5 : 5.5) * 10) / 10));
    const problemScore = Math.min(10, Math.max(4, Math.round(((commScore + techScore) / 2) * 10) / 10));
    const cultureScore = 7.0;

    const avgConfirmed100 = confirmedTurnScores.length > 0
      ? Math.round(confirmedTurnScores.reduce((s, n) => s + n, 0) / confirmedTurnScores.length)
      : null;
    const computedOverall = avgConfirmed100 !== null
      ? Math.round((avgConfirmed100 / 10) * 10) / 10
      : (useHeuristicEstimate
        ? Math.round(((commScore + techScore + problemScore + cultureScore) / 4) * 10) / 10
        : null);

    const fallbackCategories = avgConfirmed100 !== null
      ? [
        { name: "Technical Skills", score: computedOverall, color: "#22d3ee", detail: `Confirmed score across ${confirmedTurnScores.length} scored response(s).` },
        { name: "Communication", score: computedOverall, color: "#818cf8", detail: `Averaged ${avgWordCount} words per answered response.` },
        { name: "Problem Solving", score: computedOverall, color: "#a78bfa", detail: "Based on confirmed turn-level problem-solving evaluations." },
        { name: "Culture Fit", score: computedOverall, color: "#34d399", detail: "Reflects clarity and collaboration across confirmed turns." },
      ]
      : useHeuristicEstimate
        ? [
          { name: "Technical Skills", score: techScore, color: "#22d3ee", detail: `Estimated offline across ${lineCount} lines of ${language} code.` },
          { name: "Communication", score: commScore, color: "#818cf8", detail: `Estimated from ${avgWordCount} words per response.` },
          { name: "Problem Solving", score: problemScore, color: "#a78bfa", detail: "Estimated offline while evaluation service was unreachable." },
          { name: "Culture Fit", score: cultureScore, color: "#34d399", detail: "Estimated collaborative communication signal." },
        ]
        : [
          { name: "Technical Skills", score: null, color: "#22d3ee", detail: "No confirmed turn scores available yet." },
          { name: "Communication", score: null, color: "#818cf8", detail: "No confirmed turn scores available yet." },
          { name: "Problem Solving", score: null, color: "#a78bfa", detail: "No confirmed turn scores available yet." },
          { name: "Culture Fit", score: null, color: "#34d399", detail: "No confirmed turn scores available yet." },
        ];

    const fallbackStrengths = [
      answeredCount > 0 ? `Completed ${answeredCount} interview responses with steady engagement.` : "Completed interactive practice round.",
      lineCount > 2 ? `Wrote ${lineCount} lines of active code in ${language}.` : "Maintained professional interview communication.",
      avgWordCount >= 25 ? "Provided explanatory context for interview questions." : "Covered core requirements for the target role.",
    ];

    const fallbackImprovements = [
      "Incorporate concrete metrics and real-world project impact into your explanations.",
      "Deepen discussion of edge cases, complexity trade-offs, and failure scenarios.",
      "Structure technical answers with high-level architecture before jumping to details.",
    ];

    const firstAnswered = candidateAnswers.find((m) => !m.isSkipped && String(m.content || "").trim().length > 0);
    const localPracticeFocus = firstAnswered
      ? {
        skill: /explain\s*trade[-\s]?offs?/i.test(focusArea) ? "Explain trade-offs" : "Explain trade-offs",
        reason: `In your answer to "${String(firstAnswered.question || "this question").slice(0, 80)}", compare two realistic options explicitly across latency, memory, and operational complexity.`,
        exampleQuestion: firstAnswered.question || "",
        answerExcerpt: String(firstAnswered.content || "").slice(0, 200),
        exampleAnswer: String(firstAnswered.content || "").slice(0, 200),
      }
      : {
        skill: focusArea || "Explain trade-offs",
        reason: "Practicing structured trade-off comparisons sharpens architectural and problem-solving clarity.",
        exampleQuestion: "",
        answerExcerpt: "",
        exampleAnswer: "",
      };

    const allAnswerText = candidateAnswers.filter((m) => !m.isSkipped).map((m) => m.content || "").join(" ");
    const explainedList = [];
    const missedList = [];
    if (/latency|memory|space complexity|time complexity|big[-\s]?o|overhead/i.test(allAnswerText)) {
      explainedList.push("Performance, memory, or complexity implications");
    } else {
      missedList.push("Latency vs. memory / complexity comparison");
    }
    if (/consistency|availability|stale|invalidat|durab|failure/i.test(allAnswerText)) {
      explainedList.push("Consistency, failure modes, or staleness constraints");
    } else {
      missedList.push("Consistency, failure recovery, or staleness risks");
    }
    const localFocusEvaluation = /explain\s*trade[-\s]?offs?/i.test(focusArea)
      ? {
        skill: focusArea,
        explained: explainedList,
        missed: missedList,
        summary: explainedList.length > 0
          ? `Explained ${explainedList.join("; ")}${missedList.length > 0 ? `; missed ${missedList.join("; ")}` : ""}.`
          : `Did not yet cover ${missedList.join("; ")}.`,
      }
      : null;

    const nextSteps = [
      `Practice a focused 5-question mock round in your target area (${targetRole || interviewType}).`,
      "Solve related data structure and algorithm problems in the Coding Playground.",
      "Review the conversation transcript below to refine edge-case coverage.",
    ];

    const resultObj = {
      overallScore: computedOverall,
      isEstimated: useHeuristicEstimate,
      status: avgConfirmed100 !== null ? (confirmedTurnScores.length < localBreakdown.length ? "partially_scored" : "completed") : (useHeuristicEstimate ? "estimated" : "not_scored"),
      confirmedTurnCount: confirmedTurnScores.length,
      excludedTurnCount: localBreakdown.length - confirmedTurnScores.length,
      performanceLabel: computedOverall === null ? "No Confirmed Score" : (useHeuristicEstimate ? "Estimated Assessment" : (computedOverall >= 7 ? "Solid Performance" : "Review Ready")),
      performanceColor: computedOverall === null ? "#64748b" : (computedOverall >= 7 ? "#22c55e" : "#f59e0b"),
      analysisUnavailable: false,
      summary: computedOverall === null
        ? `Session recorded with ${localBreakdown.length} turn(s), but none had confirmed scores.`
        : `You completed ${answeredCount} questions across ${statsObj.duration} of interview practice for ${targetCompany || "the role"} with a confirmed score of ${computedOverall}/10.`,
      categories: fallbackCategories,
      perQuestionBreakdown: localBreakdown,
      practiceFocus: localPracticeFocus,
      focusEvaluation: localFocusEvaluation,
      strengths: fallbackStrengths,
      improvements: fallbackImprovements,
      recommendations: [
        { area: localPracticeFocus.skill, action: localPracticeFocus.reason },
        { area: "Coding Drills", action: "Complete two timed problems in the coding playground." },
      ],
      nextSteps,
      keyMoments: keyMoments.slice(0, 5),
      stats: statsObj,
      aiGenerated: false,
      analysisMode: "heuristic",
    };

    setAnalysisResult(resultObj);
    const analysisKey = getAccountStorageKey("last-interview-analysis", accountUserId);
    if (analysisKey) writeDraft(analysisKey, accountUserId, JSON.stringify(resultObj));
    setAnalysisLoading(false);
  }, [
    accountUserId,
    conversation,
    elapsed,
    focusArea,
    lineCount,
    language,
    options?.evalFlushTimeoutMs,
    targetCompany,
    targetRole,
    interviewType,
    totalPauseTime,
    upsertTurnFeedback,
  ]);

  const submitCustomInterview = useCallback(async () => {
    const code =
      questionSetCode ||
      customQuestionSetRef.current?.share_code ||
      customQuestionSetRef.current?.shareCode;
    if (!code || !customAttemptIdRef.current) {
      setSubmissionStatus("failed");
      return;
    }
    const candidateDisplayName =
      candidateName?.trim() ||
      _user?.user_metadata?.full_name ||
      _user?.fullName ||
      _user?.email ||
      "Candidate";
    const candidateDisplayEmail =
      candidateEmail?.trim() ||
      _user?.email ||
      null;
    try {
      captureProctoringSnapshot("submission");
      const res = await authFetch(`/api/interview/question-set/${code}/submit`, {
        method: "POST",
        body: JSON.stringify({
          attemptId: customAttemptIdRef.current,
          responses: conversation || [],
          scores: analysisResult?.categories || {},
          overallScore: Math.round((analysisResult?.overallScore || 0) * 10),
          duration: elapsed || 0,
          userName: candidateDisplayName,
          userEmail: candidateDisplayEmail,
          tabSwitchCount: tabSwitchCountRef.current,
          pasteCount: pasteCountRef.current,
          snapshots: proctoringSnapshotsRef.current,
        }),
      });
      if (res.ok) {
        setSubmissionStatus("saved");
        try {
          sessionStorage.removeItem(`attempt_${code}`);
        } catch { /* empty */ }
        return;
      }
      const body = await res.json().catch(() => ({}));
      setSubmissionStatus(
        res.status === 401 ? "login-required" :
          res.status === 409 ? "already-submitted" : "failed",
      );
      console.error("[Interview] Custom submission failed:", body.error || res.status);
    } catch (err) {
      setSubmissionStatus("failed");
      console.error("[Interview] Custom submission failed:", err.message);
    }
  }, [analysisResult, authFetch, conversation, elapsed, _user, questionSetCode]);

  useEffect(() => {
    if (analysisResult && typeof window !== "undefined") {
      try {
        const rawCtx = sessionStorage.getItem("multiRoundContext");
        if (rawCtx) {
          const ctx = JSON.parse(rawCtx);
          const roundScore = analysisResult.overallScore ?? analysisResult.score ?? 75;
          const multiRoundResult = {
            roundId: ctx.roundId,
            stage: ctx.stage,
            score: roundScore,
            feedback: analysisResult.feedback || analysisResult.summary || "Completed round",
            breakdown: analysisResult.breakdown || {}
          };
          sessionStorage.setItem("multiRoundResult", JSON.stringify(multiRoundResult));
        }
      } catch (e) {
        console.warn("Failed to set multiRoundResult in sessionStorage", e);
      }
    }
  }, [analysisResult]);

  // Auto-submit custom interview submission when analysis completes.
  useEffect(() => {
    if (
      phase === "summary" &&
      analysisResult &&
      (customQuestionSetRef.current || questionSetCode) &&
      !submissionSentRef.current
    ) {
      submissionSentRef.current = true;
      submitCustomInterview();
    }
  }, [phase, analysisResult, questionSetCode, submitCustomInterview]);

  useEffect(() => {
    if (phase === "interview" && !isPaused) {
      timerRef.current = setInterval(
        () => setElapsed((prev) => prev + 1),
        1000,
      );
    }
    return () => clearInterval(timerRef.current);
  }, [phase, isPaused]);

  useEffect(() => {
    // Only count time the candidate can actually answer:
    // Run the per-question clock ONLY when the candidate's turn is active and session is not paused.
    if (phase === "interview" && !isPaused && candidateTurnActive) {
      questionTimerRef.current = setInterval(
        () => setQuestionElapsed((prev) => prev + 1),
        1000,
      );
    }
    return () => clearInterval(questionTimerRef.current);
  }, [phase, isPaused, candidateTurnActive]);

  const countdownWarnedRef = useRef(false);
  useEffect(() => {
    setQuestionElapsed(0);
    countdownWarnedRef.current = false;
    limitChimePlayedRef.current = false;
  }, [questionIndex]);

  useEffect(() => {
    if (phase !== "interview" || isPaused) return;
    const resolvedStage = STAGE_MAP[interviewType] || "Technical";
    const limit = getQuestionTimeLimit(resolvedStage);
    const remaining = limit - questionElapsed;
    if (remaining === 30 && !countdownWarnedRef.current) {
      countdownWarnedRef.current = true;
      setInterviewerStatus("30 seconds remaining");
      playWarningChime(speakerMuted);
      setTimeout(() => setInterviewerStatus(""), 4000);
    }
    if (
      questionElapsed >= limit &&
      sendAnswerRef.current &&
      !isSendingRef.current
    ) {
      // Time limit: play a soft chime and let candidate finish their sentence before advancing
      if (!limitChimePlayedRef.current) {
        limitChimePlayedRef.current = true;
        playWarningChime(speakerMuted);
        setInterviewerStatus("Time limit reached — please wrap up your thought");
      }
      // If candidate is actively speaking into mic, grant wrap-up grace period to finish sentence
      const isSpeaking = voiceAI.inputActive || (voiceAI.inputLevel && voiceAI.inputLevel > 0.05);
      const hardCeiling = limit + 20;
      if (isSpeaking && questionElapsed < hardCeiling) {
        return;
      }
      console.info(
        `[AI Interview] Per-question timer expired for Q${questionIndex} (${formatTime(limit)}). Auto-submitting.`,
      );
      voiceAI.stop();
      if (silenceStageTimerRef.current)
        clearTimeout(silenceStageTimerRef.current);
      sendAnswerRef.current(true);
    }
  }, [questionElapsed, phase, isPaused, interviewType, questionIndex, voiceAI, speakerMuted]);

  useEffect(() => {
    if (phase === "summary") generateAnalysis();
  }, [phase, generateAnalysis]);

  // Persist the finished interview so it shows up in Interview History and
  // analytics. Best-effort: a failure here must never break the results page.
  useEffect(() => {
    if (phase !== "summary" || !analysisResult || !_user?.id) return;
    if (sessionSavedRef.current) return;
    sessionSavedRef.current = true;

    const latestConv = conversationRef.current || conversation || [];
    const scores = latestConv
      .filter(
        (m) =>
          m.role === "feedback" &&
          m.score !== null &&
          m.score !== undefined &&
          typeof m.score === "number" &&
          Number.isFinite(m.score) &&
          !m.isEstimated &&
          !m.isSkipped &&
          !m.isUnscored &&
          m.status !== "not_scored",
      )
      .map((m) => Number(m.score));
    const hasOverall =
      analysisResult.overallScore !== null &&
      analysisResult.overallScore !== undefined &&
      Number.isFinite(Number(analysisResult.overallScore));
    const overallScore = hasOverall
      ? Math.round(Number(analysisResult.overallScore) * 10)
      : null;

    const localSessionId = saveIdempotencyKeyRef.current || `ai-${Date.now()}`;
    const newEntry = {
      id: localSessionId,
      session_id: localSessionId,
      session_type: "single",
      company: targetCompany || "General",
      role: targetRole || "Software Engineer",
      stage: STAGE_API_MAP[interviewType] || "Technical",
      difficulty: experienceLevel === "fresher" ? "easy" : "medium",
      overall_score: overallScore,
      score: overallScore,
      scores,
      conversation,
      summary: analysisResult?.summary || analysisResult?.feedback || "",
      summary_data: analysisResult || {},
      completed_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    // Save locally immediately so history is guaranteed available
    try {
      updateInterviewHistory(_user?.isGuest ? null : _user?.id, items => [newEntry, ...items.filter((s) => s.id !== localSessionId)]);
    } catch { /* empty */ }

    authFetch("/api/company-interview/save-session", {
      method: "POST",
      headers: { "Idempotency-Key": localSessionId },
      body: JSON.stringify({
        sessionId: localSessionId,
        type: "single",
        company: targetCompany || "General",
        role: targetRole || "Software Engineer",
        stage: STAGE_API_MAP[interviewType] || "Technical",
        difficulty: experienceLevel === "fresher" ? "easy" : "medium",
        conversation,
        scores,
        overallScore,
        summaryData: analysisResult,
        completedAt: new Date().toISOString(),
      }),
    })
      .then((res) => {
        if (!res.ok) {
          sessionSavedRef.current = false;
        }
      })
      .catch((error) => {
        sessionSavedRef.current = false;
        console.warn("[Interview] Session save failed (non-critical):", error.message);
      });
  }, [
    phase,
    analysisResult,
    _user?.id,
    conversation,
    targetCompany,
    targetRole,
    interviewType,
    experienceLevel,
  ]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversation]);

  // Pause silence timers when tab is hidden or network drops
  useEffect(() => {
    const handleVisibility = () => {
      if (document.hidden) {
        if (phaseRef.current === "interview") {
          tabSwitchCountRef.current += 1;
        }
        stopSilenceHandling();
      } else {
        if (isListeningRef.current && phaseRef.current === "interview" && !isPausedRef.current) {
          startSilenceHandling();
        }
        if (phaseRef.current === "interview" && tabSwitchCountRef.current > 0) {
          setInterviewerStatus(`⚠️ Focus Alert: Tab switch #${tabSwitchCountRef.current} logged. Please remain in this window.`);
          playWarningChime(speakerMuted);
          captureProctoringSnapshot(`tab_switch_${tabSwitchCountRef.current}`);
          setTimeout(() => setInterviewerStatus(""), 4500);
        }
      }
    };
    const handleOffline = () => {
      stopSilenceHandling();
      setInterviewerStatus("Reconnecting to network...");
    };
    const handleOnline = () => {
      setInterviewerStatus("");
      if (isListeningRef.current && phaseRef.current === "interview" && !isPausedRef.current) {
        startSilenceHandling();
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    setLineCount(code ? code.split("\n").length : 1);
  }, [code]);

  useEffect(() => {
    let cameraErrorTimer;
    if (phase === "interview" && cameraOn) {
      navigator.mediaDevices
        ?.getUserMedia({ video: true, audio: false })
        .then((stream) => {
          streamRef.current = stream;
          if (videoRef.current) videoRef.current.srcObject = stream;
        })
        .catch((err) => {
          setCameraOn(false);
          const msg =
            err.name === "NotAllowedError"
              ? "Camera access denied."
              : err.name === "NotFoundError"
                ? "No camera found."
                : err.name === "NotReadableError"
                  ? "Camera in use by another app."
                  : `Camera error: ${err.message}`;
          setCameraError(msg);
          cameraErrorTimer = setTimeout(() => setCameraError(null), 5000);
        });
    }
    return () => {
      if (cameraErrorTimer) clearTimeout(cameraErrorTimer);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [phase, cameraOn]);

  const handleLanguageChange = useCallback((newLang) => {
    setLanguage(newLang);
    if (!code || code === BOILERPLATE[language]) {
      setCode(BOILERPLATE[newLang] || BOILERPLATE.python);
    }
  }, [code, language]);

  const handleReset = useCallback(() => {
    setCode(BOILERPLATE[language] || BOILERPLATE.python);
  }, [language]);

  const handleInterviewerTimeUpdate = useCallback((mode) => {
    const video =
      mode === "speaking"
        ? interviewerSpeakingVideoRef.current
        : interviewerListeningVideoRef.current;
    if (!video) return;
    interviewerPlaybackRef.current[mode] = video.currentTime || 0;
  }, []);

  const handleInterviewerLoadedMetadata = useCallback((mode) => {
    const video =
      mode === "speaking"
        ? interviewerSpeakingVideoRef.current
        : interviewerListeningVideoRef.current;
    if (!video) return;
    const savedTime = interviewerPlaybackRef.current[mode] || 0;
    const duration = video.duration || 0;
    if (duration > 0) video.currentTime = savedTime % duration;
  }, []);

  const handleInterviewerCanPlay = useCallback((mode) => {
    setInterviewerVideoReady((prev) =>
      prev[mode] ? prev : { ...prev, [mode]: true },
    );
    if (interviewerTargetModeRef.current === mode)
      setInterviewerVisibleMode(mode);
  }, []);

  useEffect(() => {
    const activeMode = aiSpeaking ? "speaking" : "listening";
    interviewerTargetModeRef.current = activeMode;
    const speakingVideo = interviewerSpeakingVideoRef.current;
    const listeningVideo = interviewerListeningVideoRef.current;
    if (!speakingVideo || !listeningVideo) return;
    const activeVideo =
      activeMode === "speaking" ? speakingVideo : listeningVideo;
    const inactiveVideo =
      activeMode === "speaking" ? listeningVideo : speakingVideo;
    if (interviewerVideoReady[activeMode])
      setInterviewerVisibleMode(activeMode);
    inactiveVideo.pause();
    activeVideo.play().catch(() => { });
    return () => {
      interviewerPlaybackRef.current[activeMode] = activeVideo.currentTime || 0;
    };
  }, [aiSpeaking, interviewerVideoReady]);

  const startInterview = async () => {
    setTranscript("");
    setAnswerReview(false);
    setPhase("connecting");
    setElapsed(0);
    setCandidateTurnActive(false);
    candidateTurnActiveRef.current = false;
    setMicOn(false);
    setQuestionElapsed(0);
    setLoading(true);
    // A previous interview may have been ended while paused (or left pause
    // stats behind). Reset everything pause-related or the new session would
    // start frozen with the mic handoff suppressed.
    setIsPaused(false);
    isPausedRef.current = false;
    pauseStartRef.current = null;
    setTotalPauseTime(0);
    setInterviewerStatus("");
    setAwaitingAnswer(false);
    setAnalysisResult(null);
    setAnalysisLoading(false);
    analysisRequestIdRef.current += 1;
    customAttemptIdRef.current = null;
    questionBankIdsRef.current = [];
    currentQuestionIdRef.current = null;
    submissionSentRef.current = false;
    sessionSavedRef.current = false;
    saveIdempotencyKeyRef.current = `ai-interview-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    setSubmissionStatus(null);
    setQuestionSetError(null);
    setQuestionSetAccessError(null);
    setResumeParseError(null);
    submittedQuestionKeyRef.current = null;
    recordedTurnsRef.current = new Set();
    cancelledTurnIdsRef.current = new Set();
    pendingFollowUpRef.current = null;
    pendingEvalsRef.current = [];
    pendingEvalPromiseRef.current = null;
    topicFollowUpCountRef.current = 0;

    const resolvedStage = STAGE_API_MAP[interviewType] || "Technical";
    const resolvedCompany = targetCompany || "Google";
    const resolvedRole = targetRole || "Software Engineer";
    const isTradeOffFocus = /explain\s*trade[-\s]?offs?/i.test(focusArea || "");

    if (realtimeMode) {
      console.warn(
        "[Pipecat] Real-time mode is temporarily unavailable, falling back to classic flow.",
      );
      setRealtimeMode(false);
    }

    const minDelay = Promise.resolve();
    const technicalOpeningFallback = isTradeOffFocus
      ? `Let's focus on explaining trade-offs today. Suppose you need to speed up a read-heavy endpoint — how would you compare an in-memory cache like Redis against read replicas or materialized views, and what trade-offs drive your choice?`
      : experienceLevel === "fresher"
        ? `Hey, welcome! So today we're going to have a technical chat — we'll cover things like databases, OOP, web concepts, that kind of stuff. But first, tell me a bit about yourself and what technologies you've been most interested in lately.`
        : `Hey, thanks for joining! So let's jump right in — can you walk me through one project you built recently? I'm curious about your design choices and the key trade-offs you made.`;

    // Immediately pre-seed opening question so it is instantly ready with zero thinking delay
    const initialOpeningFallbacks = {
      "DSA / Coding": isTradeOffFocus
        ? `Let's compare options cleanly: to check duplicates or pair sums in a large stream, would you choose a hash map or sort-and-two-pointer? Walk me through the time, space, and memory trade-offs.`
        : `Alright, let's kick things off with a coding problem. So, given an array of integers and a target sum, how would you find two numbers that add up to the target? Walk me through how you'd think about it.`,
      "System Design": `Cool, so let's talk system design. How would you go about designing something like a URL shortener — think bit.ly? What are the key pieces you'd need?`,
      Behavioral: `Hey, welcome! Thanks for making the time. Please introduce yourself in a minute or two, focusing on your background and what brings you to this opportunity.`,
      Technical: technicalOpeningFallback,
      HR: `Hey, welcome! Thanks for making the time. Please introduce yourself in a minute or two, focusing on your background and what brings you to this opportunity.`,
    };
    const preseededQuestion = initialOpeningFallbacks[resolvedStage] || technicalOpeningFallback;
    setCurrentQuestion(preseededQuestion);

    try {
      const _headers = getAuthHeaders ? getAuthHeaders() : {};
      const advancedOpts = {
        interviewerIntensity:
          experienceLevel === "fresher" ? "supportive" : "balanced",
        followUpDepth: experienceLevel === "fresher" ? "shallow" : "deep",
        answerPace: experienceLevel === "fresher" ? "slow" : "balanced",
        resumeInterviewMode:
          experienceLevel === "fresher"
            ? "fresher-hr-tech"
            : "project-deep-dive",
        questionCount: totalQuestions,
      };

      const inferredSkills = SKILL_MAP[interviewType] || [
        "Software Engineering",
        "Problem Solving",
      ];
      let resumeCtx = null;
      if (resumeFile) {
        resumeCtx = {
          candidateHeadline: `${experienceLevel === "experienced" ? "Experienced" : "Fresher"} ${resolvedRole}`,
          summary: `Resume uploaded: ${resumeFile.name}. Prioritize resume-based questioning and practical depth.`,
          coreSkills: inferredSkills,
          projectHighlights: [
            `Most relevant project from uploaded resume (${resumeFile.name})`,
          ],
          likelyQuestionAreas: [resolvedStage, ...inferredSkills.slice(0, 2)],
        };

        if (_user?.id) {
          const resumeForm = new FormData();
          resumeForm.append("resume", resumeFile);
          try {
            const resumeResponse = await authFetch("/api/portfolio/profiles/import-resume", {
              method: "POST",
              body: resumeForm,
            });
            if (!resumeResponse.ok) {
              const errorBody = await resumeResponse.json().catch(() => ({}));
              throw new Error(errorBody.error || `Resume parsing failed (${resumeResponse.status})`);
            }
            const parsedResume = await resumeResponse.json();
            const parsedProfile = parsedResume.parsed || {};
            const parsedSkills = parsedProfile.skills && typeof parsedProfile.skills === "object"
              ? Object.values(parsedProfile.skills).flat().filter(Boolean)
              : [];
            const parsedProjects = Array.isArray(parsedProfile.experience)
              ? parsedProfile.experience.slice(0, 6).map((project) => project.title || project.company || project.role || JSON.stringify(project))
              : [];
            const extractedText = typeof parsedResume.resumeText === "string"
              ? parsedResume.resumeText.slice(0, 12000)
              : "";
            resumeCtx = {
              ...resumeCtx,
              summary: parsedProfile.basicInfo?.summary || extractedText.slice(0, 1200) || resumeCtx.summary,
              coreSkills: parsedSkills.length > 0
                ? parsedSkills.slice(0, 12)
                : resumeCtx.coreSkills,
              projectHighlights: parsedProjects.length > 0
                ? parsedProjects
                : resumeCtx.projectHighlights,
              resumeText: extractedText,
            };
          } catch (resumeError) {
            setResumeParseError("Resume text could not be extracted. Starting with basic interview personalization.");
            console.warn("[Interview] Resume parsing failed; using metadata fallback:", resumeError.message);
          }
        }
      } else if (activeResumeContext) {
        resumeCtx = {
          candidateHeadline: activeResumeContext.candidateHeadline || `${experienceLevel === "experienced" ? "Experienced" : "Fresher"} ${resolvedRole}`,
          coreSkills: Array.isArray(activeResumeContext.coreSkills) && activeResumeContext.coreSkills.length > 0
            ? activeResumeContext.coreSkills.slice(0, 6)
            : inferredSkills.slice(0, 6),
          projectHighlights: Array.isArray(activeResumeContext.projectHighlights) && activeResumeContext.projectHighlights.length > 0
            ? activeResumeContext.projectHighlights.slice(0, 3)
            : [`Key project from resume`],
          likelyQuestionAreas: Array.isArray(activeResumeContext.likelyQuestionAreas) && activeResumeContext.likelyQuestionAreas.length > 0
            ? activeResumeContext.likelyQuestionAreas.slice(0, 3)
            : [resolvedStage, ...inferredSkills.slice(0, 2)],
        };
      }

      // Explicitly delete resume handoff context from sessionStorage once the interview starts
      try {
        sessionStorage.removeItem("preploop_resume_context");
      } catch {
        /* ignore storage error */
      }

      setActiveResumeContext(resumeCtx);

      const startPayload = {
        company: resolvedCompany,
        role: resolvedRole,
        stage: resolvedStage,
        difficulty: experienceLevel === "fresher" ? "easy" : "medium",
        experienceLevel,
        totalQuestions,
        interactionFormat: "voice",
        advancedOptions: advancedOpts,
        resumeContext: resumeCtx,
        interviewerName: undefined,
        generateAllQuestions: true,
        focusArea: focusArea || undefined,
      };

      const candidateDisplayName = candidateName?.trim() || _user?.user_metadata?.full_name || _user?.fullName || _user?.email || "Candidate";
      if (candidateDisplayName && candidateDisplayName !== "Candidate") {
        startPayload.userName = candidateDisplayName;
      }
      if (questionSetCode) {
        startPayload.questionSetCode = questionSetCode;
        startPayload.token = questionSetCode;
        startPayload.questionSetPasscode = questionSetPasscode;
        let storedAttemptId = customAttemptIdRef.current;
        if (!storedAttemptId && typeof sessionStorage !== 'undefined') {
          try {
            storedAttemptId = sessionStorage.getItem(`attempt_${questionSetCode}`);
          } catch { /* empty */ }
        }
        if (storedAttemptId) {
          startPayload.attemptId = storedAttemptId;
        }
        if (candidateName?.trim()) {
          startPayload.userName = candidateName.trim();
        }
        if (candidateEmail?.trim()) {
          startPayload.userEmail = candidateEmail.trim();
        }
      }

      const [res] = await Promise.all([
        authFetch("/api/company-interview/start", {
          method: "POST",
          body: JSON.stringify(startPayload),
        }),
        minDelay,
      ]);

      if (!res.ok) {
        const errorPayload = await res.json().catch(() => ({}));
        logAPIError(
          "/api/company-interview/start",
          "interview-start-http",
          res,
          { company: resolvedCompany, stage: resolvedStage, experienceLevel },
        );
        throw createHttpError(res.status, errorPayload.error || res.statusText);
      }

      const data = await res.json();
      if (data.degradationMode) {
        setDegradationMode(data.degradationMode);
      }
      if (data.speculationAllowed !== undefined) {
        setSpeculationAllowed(data.speculationAllowed);
      }
      if (data.questionSetId) {
        customQuestionSetRef.current = {
          ...(customQuestionSetRef.current || {}),
          id: data.questionSetId,
        };
      }
      if (data.attemptId) {
        customAttemptIdRef.current = data.attemptId;
        if (typeof sessionStorage !== 'undefined') {
          try {
            if (questionSetCode) {
              sessionStorage.setItem(`attempt_${questionSetCode}`, data.attemptId);
            }
            const activeRaw = sessionStorage.getItem(AI_ACTIVE_SESSION_STORAGE_KEY);
            if (activeRaw) {
              const activeParsed = JSON.parse(activeRaw);
              activeParsed.attemptId = data.attemptId;
              sessionStorage.setItem(AI_ACTIVE_SESSION_STORAGE_KEY, JSON.stringify(activeParsed));
            }
          } catch { /* empty */ }
        }
      }
      questionBankIdsRef.current = Array.isArray(data.questionBank) ? data.questionBank : [];
      currentQuestionIdRef.current = data.questionMeta?.id || null;
      if (data.context?.totalQuestions) {
        setTotalQuestions(data.context.totalQuestions);
      }
      const stageFallbacks = {
        "DSA / Coding": isTradeOffFocus
          ? `Let's compare options cleanly: to check duplicates or pair sums in a large stream, would you choose a hash map or sort-and-two-pointer? Walk me through the time, space, and memory trade-offs.`
          : `Alright, let's kick things off with a coding problem. So, given an array of integers and a target sum, how would you find two numbers that add up to the target? Walk me through how you'd think about it.`,
        "System Design": isTradeOffFocus
          ? `Let's focus on architecture trade-offs. For a URL shortener, how would you compare an auto-incrementing database ID against distributed hash/Base62 key generation across latency, collisions, and horizontal scaling?`
          : `Cool, so let's talk system design. How would you go about designing something like a URL shortener — think bit.ly? What are the key pieces you'd need?`,
        Behavioral: `Hey, welcome! Thanks for making the time. Please introduce yourself in a minute or two, focusing on your background and what brings you to this opportunity.`,
        Technical: technicalOpeningFallback,
        HR: `Hey, welcome! Thanks for making the time. Please introduce yourself in a minute or two, focusing on your background and what brings you to this opportunity.`,
      };
      const rawQuestionText =
        data.question ||
        stageFallbacks[resolvedStage] ||
        `Welcome! Let's start this ${resolvedStage.toLowerCase()} interview. Tell me about a project you've worked on that you're proud of.`;
      const questionText = sanitizeOpeningQuestionText(rawQuestionText, resolvedStage);
      setCurrentQuestion(questionText);
      const startingIndex = data.isResumed && data.questionMeta?.sequence ? Number(data.questionMeta.sequence) : 1;
      setQuestionIndex(startingIndex);
      setConversation([
        { role: "interviewer", content: questionText, timestamp: Date.now() },
      ]);

      console.log("[Interview] Pre-generating audio for first question...");
      const prefetchPromise = voiceAI.prefetch(questionText);
      await Promise.all([prefetchPromise, minDelay]);

      setPhase("interview");
      phaseRef.current = "interview";
      setLoading(false);
      setTimeout(() => captureProctoringSnapshot("session_start"), 2000);

      // Warm-up line: a short human greeting before Q1 — the most humanizing moment
      // Makes the transition from "connecting" to "interview" feel natural
      const warmupLines = {
        Google: "Hey! I'm from the SWE team here at Google. Quick heads up — I'll be taking some notes as we go, totally normal. Alright, let's get started!",
        Amazon: "Hi there! Before we jump in — just so you know, I'll be thinking about our Leadership Principles as we talk. No pressure, just context. Ready?",
        Meta: "Hey, welcome! Super glad you could make it. We keep things pretty conversational here, so just think out loud as much as you can. Let's dive in!",
        Microsoft: "Hi! Good to meet you. We like to keep these sessions collaborative, so feel free to ask clarifying questions anytime. Alright, let's get going!",
        default: "Hey, good to meet you! Just to set expectations — I'll ask a few questions and I'm really interested in how you think, not just the final answer. Ready to start?",
      };
      const warmup = warmupLines[resolvedCompany] || warmupLines.default;
      await speakInterviewerText(warmup, { isFirstQuestion: true });
      // Brief natural pause after warm-up before first question
      await new Promise(r => setTimeout(r, 400));

      await speakInterviewerText(questionText, { isFirstQuestion: true });
      handoffToCandidate();
    } catch (error) {
      if (questionSetCode) {
        setQuestionSetAccessError(
          error?.message || "Unable to continue this custom interview",
        );
        setLoading(false);
        setPhase("lobby");
        return;
      }
      const statusCode = getHttpStatus(error);
      if (statusCode !== 401)
        logAPIError(
          "/api/company-interview/start",
          "interview-start-catch",
          error,
          { stage: resolvedStage },
        );
      else
        console.warn(
          "[AI Interview API Warning] start unauthorized; using local fallback question flow.",
        );
      if (questionSetCode) {
        setQuestionSetAccessError(
          error?.message || "Unable to start this custom interview",
        );
        setLoading(false);
        return;
      }
      await minDelay;
      const catchFallbacks = {
        "DSA / Coding": isTradeOffFocus
          ? `Let's compare options: how would you trade off an O(n) space hash set vs an O(1) space two-pointer scan when checking pairs or cycles?`
          : `Alright, let's start with a fun one. Given a linked list, how would you figure out if it has a cycle in it? Talk me through your thinking.`,
        "System Design": isTradeOffFocus
          ? `Let's compare architectural options for a chat app: when would you choose WebSockets over long-polling or Server-Sent Events, and what trade-offs come with each?`
          : `So, let's say you need to design a simple chat app. How would you approach that? Think about the main components and how data flows.`,
        Behavioral: `Hey, tell me about a time you worked on a team project. What was your role, and what challenges came up?`,
        Technical: technicalOpeningFallback,
        HR: `Hey, thanks for being here! So what got you into tech in the first place? And what kind of role are you looking for right now?`,
      };
      const fallbackQ =
        catchFallbacks[resolvedStage] ||
        `Welcome! Tell me about your background and a project you're proud of.`;
      setCurrentQuestion(fallbackQ);
      setQuestionIndex(1);
      setConversation([
        { role: "interviewer", content: fallbackQ, timestamp: Date.now() },
      ]);
      const prefetchPromise = voiceAI.prefetch(fallbackQ);
      await prefetchPromise;
      setLoading(false);
      setPhase("interview");
      phaseRef.current = "interview";
      await speakInterviewerText(fallbackQ, { isFirstQuestion: true });
      handoffToCandidate();
    }
  };

  const fetchNextQuestion = useCallback(
    async (options = {}) => {
      try {
        const resolvedStage = STAGE_API_MAP[interviewType] || "Technical";
        const resolvedType = options.type || interviewType || "technical";
        const resolvedDifficulty = options.difficulty || (experienceLevel === "fresher" ? "easy" : "medium");
        const candidateResponses = options.previousResponses || conversation
          .filter((m) => m.role === "candidate")
          .map((m) => ({
            question: m.question,
            answer: m.cleanContent || m.content,
          }));
        const scores = options.previousScores || (rollingScoresRef.current.length > 0 ? rollingScoresRef.current : completedScoresRef.current) || [];

        const payload = {
          type: resolvedType,
          difficulty: resolvedDifficulty,
          previousResponses: candidateResponses,
          previousScores: scores,
          stage: resolvedStage,
          ...options,
        };

        let res = await authFetch("/api/interview/next-question", {
          method: "POST",
          body: JSON.stringify(payload),
        }).catch(() => null);

        if (!res || !res.ok) {
          res = await authFetch("/api/ai/interview/next-question", {
            method: "POST",
            body: JSON.stringify(payload),
          }).catch(() => null);
        }

        if (!res || !res.ok) {
          res = await authFetch("/api/ai/interview/v2/next-question", {
            method: "POST",
            body: JSON.stringify(payload),
          }).catch(() => null);
        }

        if (res && res.ok) {
          const data = await res.json();
          return data?.question || data;
        }
        return null;
      } catch (err) {
        console.warn("[Interview] /next-question API request error:", err);
        return null;
      }
    },
    [interviewType, experienceLevel, conversation],
  );

  const sendAnswer = async (isAutoSkip = false, answerOverride = null, meta = {}) => {
    if (isSendingRef.current) return;
    isSendingRef.current = true;
    setAnswerReview(false);
    speakSequenceCancelledRef.current = false;
    totalTurnsCountRef.current += 1;
    const isResumingPending = Boolean(meta?.resumePendingTurn && pendingFollowUpRef.current);
    const pendingSnap = isResumingPending ? pendingFollowUpRef.current : null;
    const turnId = pendingSnap?.turnId || ++currentTurnIdRef.current;
    try {
      // Await eval N-1 before next turn's difficulty and completion decision (bounded timeout)
      if (pendingEvalPromiseRef.current) {
        try {
          const evalWaitMs = Math.min(3000, Number(options?.turnEvalWaitMs ?? 3000));
          const prevEvalRes = await Promise.race([
            pendingEvalPromiseRef.current,
            new Promise((resolve) => setTimeout(() => resolve(null), evalWaitMs)),
          ]);
          if (prevEvalRes && typeof prevEvalRes.score === "number" && !prevEvalRes.isEstimated && !prevEvalRes.isSkipped && !prevEvalRes.isUnscored) {
            latestCompletedScoreRef.current = prevEvalRes.score;
            rollingScoresRef.current.push(prevEvalRes.score);
            if (rollingScoresRef.current.length > 10) rollingScoresRef.current.shift();
          }
        } catch (err) {
          console.warn("[Interview] Prior eval settled with error:", err);
        }
        pendingEvalPromiseRef.current = null;
      }
      if (speakSequenceCancelledRef.current) {
        isSendingRef.current = false;
        return;
      }

      playSentChime(speakerMuted);
      setCandidateTurnActive(false);
      candidateTurnActiveRef.current = false;
      setMicOn(false);
      if (questionTimerRef.current) {
        clearInterval(questionTimerRef.current);
        questionTimerRef.current = null;
      }
      stopSilenceHandling();
      setSilenceStage(0);
      setCheckInActive(false);
      setWrapUpWarning(false);
      if (isListeningRef.current) stopVoiceRecording();
      voiceAI.interrupt();
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      setAiSpeaking(false);

      const currentTranscript = stateRefs.current.transcript.trim();
      // Shared private interviews are voice-only. Ignore stale/manual text input
      // so an invitee cannot accidentally submit a typed answer through another UI.
      const currentUserInput = questionSetCode ? "" : stateRefs.current.userInput.trim();
      // Include any pending interim text or hook transcript that hasn't been finalized by browser STT yet.
      // This prevents the last few words from being silently dropped.
      const interimText = (voiceAI.interimText || "").trim();
      const hookTranscript = (voiceAI.transcript || "").trim();
      const fullTranscript = (
        currentTranscript ||
        hookTranscript ||
        interimText ||
        ""
      ).trim();
      const providedAnswer = pendingSnap
        ? pendingSnap.rawAnswer
        : (answerOverride?.trim() || currentUserInput || fullTranscript);

      const answer =
        pendingSnap
          ? pendingSnap.rawAnswer
          : isAutoSkip === true && !providedAnswer
            ? "I do not have a response to this question."
            : providedAnswer || "I do not have a response to this question.";

      if (!pendingSnap) {
        if (isAutoSkip === true && !providedAnswer) {
          consecutiveSilentQuestionsRef.current += 1;
          setConsecutiveSilentQuestions(consecutiveSilentQuestionsRef.current);
        } else if (answer && answer.length > 10 && answer !== "I do not have a response to this question.") {
          consecutiveSilentQuestionsRef.current = 0;
          setConsecutiveSilentQuestions(0);
        }

        if (answer && answer.length > 10 && answer !== "I do not have a response to this question.")
          intelligence.analyzeAnswer(answer, currentQuestion).catch(() => { });
        if (!answer && !stateRefs.current.code.trim() && isAutoSkip !== true) {
          isSendingRef.current = false;
          return;
        }
      }

      const activeQuestionText = pendingSnap ? pendingSnap.currentQuestion : currentQuestion;
      const questionKey = pendingSnap
        ? pendingSnap.questionKey
        : `${questionIndexRef.current}:${topicFollowUpCountRef.current}:${activeQuestionText}`;
      if (!isResumingPending && recordedTurnsRef.current.has(questionKey)) {
        isSendingRef.current = false;
        return;
      }
      recordedTurnsRef.current.add(questionKey);
      submittedQuestionKeyRef.current = questionKey;

      const isSkippedQuestion = pendingSnap
        ? pendingSnap.isSkippedQuestion
        : (isAutoSkip === true && !providedAnswer);
      const skipReason = meta?.reason || (isAutoSkip ? "silence_timeout" : "user_skipped");

      const rawAnswer = answer;
      const cleanAnswerForLlm = stripFillersForLlm(correctSttTechnicalTerms(answer));
      const currentCode = pendingSnap ? pendingSnap.currentCode : stateRefs.current.code.trim();
      const fullAnswer = currentCode
        ? `${rawAnswer}\n\n${CODE_DELIMITER_MARKER}\n${currentCode}`
        : rawAnswer;
      const fullAnswerForLlm = currentCode
        ? `${cleanAnswerForLlm}\n\n${CODE_DELIMITER_MARKER}\n${currentCode}`
        : cleanAnswerForLlm;

      const resolvedStage = pendingSnap?.resolvedStage || STAGE_API_MAP[interviewType] || "Technical";
      if (!isResumingPending) {
        setConversation((prev) => [
          ...prev,
          {
            role: "candidate",
            turnId,
            content: isSkippedQuestion
              ? (skipReason === "user_skipped" ? "[Question skipped by candidate]" : "[No response - question timed out]")
              : (rawAnswer || "[Code submitted]"),
            finalText: rawAnswer || "",
            cleanContent: cleanAnswerForLlm,
            sttSource: meta?.sttSource || (isListeningRef.current ? "browser-stt" : "typed"),
            confidence: meta?.confidence ?? (rawAnswer ? 0.98 : null),
            question: activeQuestionText,
            questionNumber: questionIndexRef.current,
            questionId: currentQuestionIdRef.current,
            stage: resolvedStage,
            status: isSkippedQuestion ? "unanswered" : "answered",
            reason: isSkippedQuestion ? skipReason : null,
            isSkipped: isSkippedQuestion,
            timestamp: Date.now(),
          },
        ]);
        setUserInput("");
        setTranscript("");
      }
      setLoading(true);

      const resolvedCompany = pendingSnap?.resolvedCompany || targetCompany || "Google";
      const resolvedRole = pendingSnap?.resolvedRole || targetRole || "Software Engineer";
      const isTradeOffFocus = /explain\s*trade[-\s]?offs?/i.test(focusArea || "");

      // P0-A Answer Classification: before calling decideNextTurnAction, classify candidate answers accurately
      const candidateAnswersHistory = (conversationRef.current || conversation)
        .filter((m) => m.role === "candidate")
        .map((m) => m.cleanContent || m.content);

      const classifiedAnswerType = pendingSnap?.classifiedAnswerType || classifyCandidateAnswer(rawAnswer, {
        code: currentCode,
        meta,
        isAutoSkip,
        previousAnswers: candidateAnswersHistory,
      });

      const isLastQ = pendingSnap ? pendingSnap.isLastQ : questionIndexRef.current >= totalQuestions;
      const tradeOffsCovered = Boolean(
        meta?.tradeOffsCovered ||
        /\b(trade-offs?|tradeoffs?|space\s+complexity|time\s+complexity|O\([1nlog\s]+\))\b/i.test(rawAnswer)
      );
      const nextTurnDecision = pendingSnap?.nextTurnDecision || decideNextTurnAction({
        topicFollowUpCount: topicFollowUpCountRef.current,
        answerType: classifiedAnswerType,
        isLastQuestion: isLastQ,
        tradeOffsCovered,
      });

      logInterviewTelemetry("turn_routing_decision", {
        questionIndex: questionIndexRef.current,
        answerType: classifiedAnswerType,
        action: nextTurnDecision.action,
        topicFollowUpCount: topicFollowUpCountRef.current,
        nextTopicFollowUpCount: nextTurnDecision.nextTopicFollowUpCount,
        needsRedirect: nextTurnDecision.needsRedirect,
        neutralReaction: nextTurnDecision.neutralReaction,
      });

      const technicalFollowUpFallbacks = isTradeOffFocus
        ? [
          "What trade-offs did you consider compared to an alternative approach — for example across latency, memory, or complexity?",
          "How would you compare a write-through cache against a write-behind cache here, and when does each win?",
          "Between vertical scaling and sharding/partitioning for this workload, which trade-offs matter most?",
        ]
        : experienceLevel === "fresher"
          ? [
            "Can you connect that to a class project, internship, or side project you worked on?",
            "Can you give one concrete example from something you built or studied?",
            "Can you walk me through a specific project or coursework example that shows that in practice?",
          ]
          : [
            "Can you walk me through your approach step by step, including trade-offs?",
            "What alternative would you consider, and why?",
            "How would you apply that in a real system or team setting?",
          ];

      const pickTechnicalFollowUpFallback = (seed = 0) =>
        technicalFollowUpFallbacks[
        Math.abs(seed) % technicalFollowUpFallbacks.length
        ];

      try {
        const _headers = getAuthHeaders ? getAuthHeaders() : {};
        const followUpAdvancedOpts = {
          interviewerIntensity:
            experienceLevel === "fresher" ? "supportive" : "balanced",
          followUpDepth: experienceLevel === "fresher" ? "shallow" : "deep",
          answerPace: experienceLevel === "fresher" ? "slow" : "balanced",
          resumeInterviewMode:
            experienceLevel === "fresher"
              ? "fresher-hr-tech"
              : "project-deep-dive",
          questionCount: totalQuestions,
        };

        const followUpPayload = pendingSnap?.followUpPayload || {
          previousQuestion: activeQuestionText,
          userAnswer: fullAnswerForLlm || fullAnswer,
          rawUserAnswer: fullAnswer,
          questionNumber: questionIndexRef.current + 1,
          totalQuestions,
          topicFollowUpCount: topicFollowUpCountRef.current,
          answerType: classifiedAnswerType,
          nextAction: nextTurnDecision.action,
          needsRedirect: nextTurnDecision.needsRedirect,
          neutralReaction: nextTurnDecision.neutralReaction,
          tradeOffsCovered,
          isLastQuestion: isLastQ,
          focusArea: focusArea || undefined,
          company: resolvedCompany,
          role: resolvedRole,
          stage: resolvedStage,
          difficulty: experienceLevel === "fresher" ? "easy" : "medium",
          experienceLevel,
          conversationHistory: (conversationRef.current || conversation)
            .filter((m) => m.role === "interviewer" || m.role === "candidate" || m.role === "clarification-question")
            .slice(-12)
            .map((m) => ({
              role: m.role === "interviewer" ? "interviewer" : "candidate",
              content: m.cleanContent || m.content,
            })),
          code: code.trim() || undefined,
          codeLanguage: language,
          advancedOptions: followUpAdvancedOpts,
          resumeContext: activeResumeContext,
          useRealQuestions: questionBankIdsRef.current.length > 0,
          questionBankIds: questionBankIdsRef.current,
          currentQuestionId: currentQuestionIdRef.current,
          interviewerMood,
          wasRescued: wasRescuedRef.current,
          rescueCount: rescueCountRef.current,
          cumulativeScores: (conversationRef.current || conversation).filter((m) => m.role === 'feedback' && typeof m.score === 'number' && !m.isSkipped && !m.isUnscored).map((m) => m.score),
          previousScores: rollingScoresRef.current,
          whiteboardSnapshot: whiteboardSnapshot || undefined,
        };

        pendingFollowUpRef.current = {
          turnId,
          questionKey,
          followUpPayload,
          classifiedAnswerType,
          nextTurnDecision,
          isLastQ,
          isSkippedQuestion,
          fullAnswer,
          rawAnswer,
          currentQuestion: activeQuestionText,
          currentCode,
          resolvedStage,
          resolvedCompany,
          resolvedRole,
        };

        if ((typeof navigator !== "undefined" && navigator.onLine === false) || (!isResumingPending && !isOnlineRef.current)) {
          setLoading(false);
          updateLifecycle(INTERVIEW_LIFECYCLE.RECONNECTING, "connection_dropped_after_submit");
          return;
        }

        if (allAdminQuestionsRef.current?.length > 0 || questionSetCode) {
          followUpPayload.questionSource = 'admin-custom';
          followUpPayload.questionSetCode = questionSetCode;
          followUpPayload.token = questionSetCode;
          followUpPayload.attemptId = customAttemptIdRef.current;
        }

        followUpPayload.lastScore = latestCompletedScoreRef.current;
        followUpPayload.cumulativeScores = completedScoresRef.current;
        followUpPayload.previousScores = rollingScoresRef.current;

        let data = null;
        const finalAnswerTrimmed = (fullAnswer || "").trim();
        const speculatedAnswerTrimmed = (speculativeFastReplyRef.current?.answer || "").trim();

        // NORMALIZED EXACT TRANSCRIPT COMPARISON:
        // Strip trailing punctuation & collapse whitespace so punctuation variations don't discard valid prefetches
        const normFinal = finalAnswerTrimmed.toLowerCase().replace(/[.,!?;:]/g, "").replace(/\s+/g, " ").trim();
        const normSpec = speculatedAnswerTrimmed.toLowerCase().replace(/[.,!?;:]/g, "").replace(/\s+/g, " ").trim();

        if (
          speculativeFastReplyRef.current &&
          (speculatedAnswerTrimmed === finalAnswerTrimmed || (normFinal.length >= 10 && normSpec === normFinal)) &&
          Date.now() - speculativeFastReplyRef.current.timestamp < 12000
        ) {
          console.log("[Interview] ⚡ Speculative Fast-Reply HIT (Exact/Normalized match)! Reusing pre-generated spoken response.");
          data = speculativeFastReplyRef.current.data;
          speculativeHitsRef.current += 1;
        } else {
          if (speculativeFastReplyRef.current) {
            console.log("[Interview] 🔄 Speculative Fast-Reply DISCARDED: transcript changed after mid-pause. Regenerating.");
            speculativeDiscardsRef.current += 1;
          }
        }
        abortSpeculative();

        let deadAirTimer = null;
        if (!data) {
          deadAirTimer = setTimeout(() => {
            if (isSendingRef.current && !speakSequenceCancelledRef.current) {
              if (turnsSinceLastBackchannelRef.current >= 3) {
                console.log("[Interview] Reply taking >1s, firing immediate backchannel clip (capped 1 per 3 turns)");
                recordTurnEvent(questionIndexRef.current, "backchannel_started");
                voiceAI.playImmediateBackchannel?.('mmhmm');
                turnsSinceLastBackchannelRef.current = 0;
              }
            }
          }, 1000);
        }

        if (!data) {
          const controller = new AbortController();
          followUpAbortControllerRef.current = controller;
          let res = await authFetch("/api/company-interview/fast-reply", {
            method: "POST",
            body: JSON.stringify(followUpPayload),
            signal: controller.signal,
          }).catch(() => null);

          if (controller.signal.aborted || speakSequenceCancelledRef.current) return;
          if (!res || !res.ok) {
            res = await authFetch("/api/company-interview/follow-up", {
              method: "POST",
              body: JSON.stringify(followUpPayload),
              signal: controller.signal,
            });
          }

          if (speakSequenceCancelledRef.current) {
            isSendingRef.current = false;
            return;
          }

          if (deadAirTimer) clearTimeout(deadAirTimer);
          recordTurnEvent(questionIndexRef.current, "reply_llm_ready");
          if (!res.ok) {
            logAPIError(
              "/api/company-interview/follow-up",
              "follow-up-http",
              res,
              { stage: resolvedStage, questionIndex, experienceLevel },
            );
            throw createHttpError(res.status, res.statusText);
          }

          data = await res.json();
        }
        if (speakSequenceCancelledRef.current) return;

        if (data?.interviewerNotice) {
          setConversation((prev) => [
            ...prev,
            {
              role: "system",
              content: data.interviewerNotice,
              timestamp: Date.now(),
            },
          ]);
        }

        if (speakSequenceCancelledRef.current) {
          isSendingRef.current = false;
          return;
        }

        // Follow-up & turn evaluation can now run without duplicate candidate messages.
        pendingFollowUpRef.current = null;

        if (isSkippedQuestion) {
          upsertTurnFeedback({
            role: "feedback",
            turnId,
            content: "Question skipped — excluded from confirmed score.",
            score: null,
            isSkipped: true,
            status: "skipped",
            strengths: [],
            improvements: [],
            timestamp: Date.now(),
          });
        } else {
          // Launch decoupled turn evaluation asynchronously in the background
          const evalCtrl = new AbortController();
          currentTurnEvalAbortControllerRef.current = evalCtrl;
          const turnEvalPromise = authFetch("/api/company-interview/evaluate-turn", {
            method: "POST",
            body: JSON.stringify({
              turnId,
              company: resolvedCompany,
              role: resolvedRole,
              stage: resolvedStage,
              previousQuestion: activeQuestionText,
              userAnswer: fullAnswer,
              code: currentCode || undefined,
              codeLanguage: language,
              questionNumber: questionIndexRef.current,
              interviewerMood,
              focusArea: focusArea || undefined,
            }),
            signal: evalCtrl.signal,
          })
            .then(async (evalRes) => {
              if (!evalRes.ok) throw new Error(`Eval error ${evalRes.status}`);
              const evalData = await evalRes.json();
              const resolvedEvalTurnId = evalData?.turnId ?? turnId;
              const isConfirmedEvalScore =
                evalData &&
                typeof evalData.score === "number" &&
                Number.isFinite(evalData.score) &&
                !evalData.isEstimated &&
                !evalData.isSkipped &&
                !evalData.isUnscored;
              if (isConfirmedEvalScore) {
                latestCompletedScoreRef.current = evalData.score;
                completedScoresRef.current.push(evalData.score);
                rollingScoresRef.current.push(evalData.score);
                if (rollingScoresRef.current.length > 10) rollingScoresRef.current.shift();
              }
              if (!cancelledTurnIdsRef.current.has(resolvedEvalTurnId)) {
                upsertTurnFeedback({
                  role: "feedback",
                  turnId: resolvedEvalTurnId,
                  content: evalData.feedback || (evalData.isEstimated ? "Answer recorded (Estimated score)." : "Answer recorded."),
                  score: typeof evalData.score === "number" && Number.isFinite(evalData.score) ? evalData.score : null,
                  isEstimated: evalData.isEstimated === true,
                  isSkipped: evalData.isSkipped === true,
                  isUnscored: evalData.isUnscored === true,
                  status: evalData.status || (evalData.isEstimated ? "estimated" : "scored"),
                  evalModelUsed: evalData.evalModelUsed,
                  strengths: Array.isArray(evalData.strengths) ? evalData.strengths : [],
                  improvements: Array.isArray(evalData.improvements) ? evalData.improvements : [],
                  hint: evalData.hint || "",
                  reaction: evalData.interviewerReaction || null,
                  timestamp: Date.now(),
                });
              }
              return evalData;
            })
            .catch((err) => {
              if (err.name !== "AbortError") {
                console.warn("[Interview] Async turn eval failed:", err.message);
                if (!cancelledTurnIdsRef.current.has(turnId)) {
                  const hasScoredAlready = (conversationRef.current || []).some(
                    (m) => m.role === "feedback" && m.turnId === turnId && typeof m.score === "number",
                  );
                  if (!hasScoredAlready) {
                    upsertTurnFeedback({
                      role: "feedback",
                      turnId,
                      content: "Turn evaluation unavailable (not scored).",
                      score: null,
                      isUnscored: true,
                      status: "not_scored",
                      strengths: [],
                      improvements: [],
                      timestamp: Date.now(),
                    });
                  }
                }
              }
              return null;
            })
            .finally(() => {
              pendingEvalsRef.current = (pendingEvalsRef.current || []).filter((e) => e.id !== turnId);
              if (pendingEvalPromiseRef.current === turnEvalPromise) {
                pendingEvalPromiseRef.current = null;
              }
            });

          pendingEvalPromiseRef.current = turnEvalPromise;
          pendingEvalsRef.current.push({ id: turnId, promise: turnEvalPromise, controller: evalCtrl });
        }

        if (data.interviewerMood) setInterviewerMood(data.interviewerMood);
        const rawFeedbackScore = data.feedback?.score ?? data.score;
        const hasFeedbackScore = typeof rawFeedbackScore === "number" && Number.isFinite(rawFeedbackScore);
        const feedbackScore = hasFeedbackScore ? rawFeedbackScore : null;
        if (data.stageLabel) setStageLabel(data.stageLabel);

        const nextQ =
          data.followUpQuestion || data.nextQuestion || data.question;
        const closingRemark = data.closingRemark;
        const resolvedAction = data.nextAction || nextTurnDecision.action;
        const isFollowUpSameTopic = resolvedAction === "follow_up" || resolvedAction === "clarification_response";
        const reachedQuestionLimit = !isFollowUpSameTopic && questionIndexRef.current >= totalQuestions;
        const isInterviewOver = data.complete === true || resolvedAction === "complete" || reachedQuestionLimit;

        // Micro-coaching toast & Adaptive difficulty notification update
        const newDifficulty = (data.difficultyLevel || data.difficulty || '').toLowerCase().trim();
        const prevDifficulty = currentDifficultyRef.current;
        const difficultyRank = { easy: 1, medium: 2, hard: 3, staff_architectural: 4 };

        const isStepUp = Boolean(
          data.isStepUp ||
          (newDifficulty && prevDifficulty && difficultyRank[newDifficulty] > difficultyRank[prevDifficulty]) ||
          (data.adaptiveNote && /step(ping)?\s*up|increased?\s*difficulty|challenging|advanced/i.test(data.adaptiveNote))
        );

        const isScaffolding = Boolean(
          data.scaffoldingAction === 'BREAKDOWN_QUESTION' ||
          data.scaffoldingAction === 'PROGRESSIVE_HINT' ||
          data.scaffoldingActive ||
          data.wasRescued ||
          (data.adaptiveNote && /scaffold|rescue|breaking\s*down/i.test(data.adaptiveNote))
        );

        if (newDifficulty && difficultyRank[newDifficulty]) {
          currentDifficultyRef.current = newDifficulty;
          setCurrentDifficulty(newDifficulty);
        }

        const firstStrength = Array.isArray(data.strengths) && data.strengths[0] ? data.strengths[0] : null;
        const firstImprovement = Array.isArray(data.improvements) && data.improvements[0] ? data.improvements[0] : null;

        if (!isSkippedQuestion && (feedbackScore !== null || feedbackScore === 0)) {
          if (typeof feedbackScore === "number" && Number.isFinite(feedbackScore) && !rollingScoresRef.current.includes(feedbackScore)) {
            rollingScoresRef.current.push(feedbackScore);
            if (rollingScoresRef.current.length > 10) rollingScoresRef.current.shift();
          }

          if (isStepUp) {
            const stepUpToast = {
              level: 'strong',
              text: `Difficulty Stepped Up: ${(newDifficulty || 'advanced').toUpperCase()}`,
              color: 'purple',
              score: feedbackScore,
              adaptiveNotification: data.adaptiveNote || 'Great performance! Stepping up difficulty to challenge your technical depth.',
              isDifficultyChange: true,
              isStepUp: true,
              questionIndex: questionIndexRef.current,
              strength: firstStrength,
              improvement: firstImprovement,
            };
            setScoreCue(stepUpToast);
            setAdaptiveNotice(stepUpToast.adaptiveNotification);
          } else if (isScaffolding) {
            const scaffoldToast = {
              level: 'fair',
              text: 'Scaffolding Support Active',
              color: 'cyan',
              score: feedbackScore,
              adaptiveNotification: data.adaptiveNote || "We've broken this down into guided steps to help you build toward the complete solution.",
              isDifficultyChange: true,
              isScaffolding: true,
              questionIndex: questionIndexRef.current,
              strength: firstStrength,
              improvement: firstImprovement,
            };
            setScoreCue(scaffoldToast);
            setAdaptiveNotice(scaffoldToast.adaptiveNotification);
          } else {
            const scoreBand = feedbackScore >= 85 ? { level: 'strong', text: 'Strong Answer', color: 'green' }
              : feedbackScore >= 70 ? { level: 'good', text: 'Good Response', color: 'yellow' }
                : feedbackScore >= 55 ? { level: 'fair', text: 'Fair Attempt', color: 'orange' }
                  : { level: 'weak', text: 'Needs Improvement', color: 'red' };
            setScoreCue({
              ...scoreBand,
              score: feedbackScore,
              strength: firstStrength,
              improvement: firstImprovement,
              questionIndex: questionIndexRef.current,
            });
          }
        }

        // Per-answer feedback is part of the conversation so the sidebar,
        // results transcript, and /evaluate QA extraction all see it.
        const feedbackObject =
          data.feedback && typeof data.feedback === "object" ? data.feedback : null;
        const feedbackContent = String(
          typeof data.feedback === "string"
            ? data.feedback
            : feedbackObject?.content || feedbackObject?.text || "",
        ).trim();
        if (!isSkippedQuestion && (feedbackContent || feedbackScore !== null)) {
          const existingEvalFeedback = (conversationRef.current || []).find(
            (m) => m.role === "feedback" && m.turnId === turnId && !m.isEstimated,
          );
          if (!existingEvalFeedback) {
            upsertTurnFeedback({
              role: "feedback",
              turnId,
              content: feedbackContent || "Answer recorded.",
              score: feedbackScore,
              isEstimated: feedbackScore !== null && data.provider === "deterministic-fallback",
              status: feedbackScore !== null ? (data.provider === "deterministic-fallback" ? "estimated" : "scored") : "not_scored",
              strengths: Array.isArray(data.strengths) ? data.strengths : [],
              improvements: Array.isArray(data.improvements) ? data.improvements : [],
              hint: data.hint || "",
              reaction: data.interviewerReaction || null,
              timestamp: Date.now(),
            });
          }
        }

        const followUpFallbackByStage = {
          "DSA / Coding":
            "Can you walk me through your approach step by step, and then share the time and space complexity?",
          "System Design":
            "Can you explain your architecture step by step, including key trade-offs and bottlenecks?",
          Behavioral:
            "Can you walk me through that situation using STAR: Situation, Task, Action, and Result?",
          Technical: pickTechnicalFollowUpFallback(questionIndex - 1),
          HR: "Can you share one concrete example that supports your answer?",
        };
        const fallbackQ =
          followUpFallbackByStage[resolvedStage] ||
          "Can you walk me through your approach step by step, including trade-offs?";
        const continueQ =
          typeof nextQ === "string" && nextQ.trim().length > 0
            ? nextQ
            : fallbackQ;

        // Dead-End Rescue Handling (Phase 3B)
        if (data.rescueMode === true) {
          wasRescuedRef.current = true;
          rescueCountRef.current += 1;
          const rescueQ = data.followUpQuestion || data.nextQuestion || continueQ;
          setInterviewerStatus("Guiding you...");
          setLoading(false);
          const rescueMicro = data.microReaction || "No problem at all, let's break this down together.";
          await voiceAI.waitForBackchannel?.();
          if (speakSequenceCancelledRef.current) return;
          await speakSequence([rescueMicro, rescueQ], { pauseMs: 400 });
          if (speakSequenceCancelledRef.current) return;
          currentQuestionIdRef.current = data.questionMeta?.id || null;
          setCurrentQuestion(rescueQ);
          setConversation((prev) => [
            ...prev,
            { role: "interviewer", content: rescueQ, turnId, timestamp: Date.now(), isRescue: true },
          ]);
          setInterviewerStatus("");
          handoffToCandidate();
          return;
        }

        // Regular progression resets rescue and live code review counters
        wasRescuedRef.current = false;
        rescueCountRef.current = 0;
        liveCodeReviewCountRef.current = 0;

        const reaction = getInterviewerReaction(feedbackScore, interviewType);
        const microReactions = {
          high: ["That's a really solid answer.", "Nice, I like that.", "Good thinking on that one.", "Yeah, that makes a lot of sense."],
          mid: ["Got it, thanks for walking me through that.", "Okay, I see where you're going.", "Alright, fair enough.", "Understood, that gives me good context."],
          low: ["Okay, let's explore that a bit more.", "Alright, let's try a different angle.", "Got it, let me follow up on that.", "Okay, let's dig into this further."],
        };
        const reactionPool = feedbackScore >= 80 ? microReactions.high : feedbackScore >= 55 ? microReactions.mid : microReactions.low;
        const spokenMicroReaction = reactionPool[questionIndexRef.current % reactionPool.length];
        const microToSpeak = meta?.stuckNotice || data.microReaction || spokenMicroReaction;

        if (!isInterviewOver) {
          // Concurrent prefetch: pipeline the next question in the background
          // so it's ready while the micro-reaction is already speaking aloud
          voiceAI.prefetch(continueQ).catch(() => { });
        }

        if (isInterviewOver) {
          // Wrap-Up Ritual Multi-Part Closing (Phase 4B)
          const closingSeq = Array.isArray(data.closingSequence) && data.closingSequence.length > 0
            ? data.closingSequence
            : [data.closingRemark || closingRemark || "Great job today! Thank you for your time. We'll be in touch soon."];
          const fullClosingText = closingSeq.join(" ");
          await voiceAI.prefetch(closingSeq[0]);
          if (speakSequenceCancelledRef.current) return;
          setConversation((prev) => [
            ...prev,
            {
              role: "interviewer",
              content: fullClosingText,
              turnId,
              timestamp: Date.now(),
            },
          ]);
          setLoading(false);
          await speakSequence(closingSeq, { pauseMs: 600 });
          if (speakSequenceCancelledRef.current) return;
          setTimeout(() => endInterview(), 1500);
        } else if (consecutiveSilentQuestionsRef.current >= CONSECUTIVE_SILENT_THRESHOLD) {
          const earlyEndText =
            "I notice you might need more time to prepare today. That's completely okay! Let's wrap up our session here. I've compiled your feedback on the questions we covered. Thank you for your time, and feel free to return whenever you're ready!";
          setConversation((prev) => [
            ...prev,
            {
              role: "interviewer",
              content: earlyEndText,
              turnId,
              timestamp: Date.now(),
            },
          ]);
          setLoading(false);
          await speakInterviewerText(earlyEndText);
          if (speakSequenceCancelledRef.current) return;
          setTimeout(() => endInterview("consecutive_silence"), 1500);
        } else {
          let finalMicroToSpeak = microToSpeak;
          const effectiveAnswerType = data?.answerType || classifiedAnswerType;
          const isNeutralTurn = nextTurnDecision.neutralReaction || effectiveAnswerType === 'wrong' || effectiveAnswerType === 'dont_know' || effectiveAnswerType === 'off_topic';
          if (isNeutralTurn) {
            setInterviewerStatus("Noted");
            const neutralReactions = [
              "Understood, let's look at the next part.",
              "Okay, let's move forward.",
              "Alright, let's take a look at this next question.",
              "Fair enough, let's continue."
            ];
            finalMicroToSpeak = neutralReactions[questionIndexRef.current % neutralReactions.length];
          } else {
            setInterviewerStatus(`${reaction.emoji} ${reaction.text}`);
          }
          setLoading(false);

          // Pacing & Latency Budget (Item 1):
          // Measure elapsed time since speech pause was confirmed (sttEndedAtRef).
          // If the reply is ready in 500ms and target gap is 700ms, wait ONLY remaining 200ms.
          // If elapsed >= target gap, wait 0ms — never stack delay on top of LLM time to prevent blowing 3.5s p95!
          const pauseConfirmedTime = sttEndedAtRef.current || Date.now();
          const naturalTargetGapMs = getThinkingDelayMs(fullAnswer, { deterministic: true });
          const elapsedSinceConfirmedPause = Date.now() - pauseConfirmedTime;
          const remainingDelayMs = Math.max(0, naturalTargetGapMs - elapsedSinceConfirmedPause);
          if (remainingDelayMs > 0) {
            await new Promise((r) => setTimeout(r, remainingDelayMs));
          }
          const speechAnchor = lastSpeechDetectedAtRef.current || pauseConfirmedTime;
          let actualReplyGapMs = null;
          let lastSpeechToFirstAudioLatencyMs = null;

          // Opener variation guard (Part B Section 2: Vary openers, don't repeat within 3 turns)
          if (!isNeutralTurn) {
            const CANDIDATE_OPENERS = ['Okay,', 'Right,', 'Interesting,', 'Fair enough,', 'Got it,', 'Understood,'];
            const currentOpener = CANDIDATE_OPENERS.find((op) => finalMicroToSpeak.toLowerCase().startsWith(op.slice(0, -1).toLowerCase()));
            if (currentOpener && recentOpenersRef.current.includes(currentOpener.toLowerCase())) {
              const available = CANDIDATE_OPENERS.filter((op) => !recentOpenersRef.current.includes(op.toLowerCase()));
              const replacement = available[Math.floor(Math.random() * available.length)] || CANDIDATE_OPENERS[0];
              finalMicroToSpeak = finalMicroToSpeak.replace(new RegExp(`^${currentOpener.slice(0, -1)}[,\\s]*`, 'i'), replacement + ' ');
              recentOpenersRef.current.push(replacement.toLowerCase());
            } else if (currentOpener) {
              recentOpenersRef.current.push(currentOpener.toLowerCase());
            }
            if (recentOpenersRef.current.length > 3) recentOpenersRef.current.shift();
          }

          // Soften delivery for hard moments (Part B Section 4)
          const isHardMoment = effectiveAnswerType === 'wrong' || effectiveAnswerType === 'dont_know' || effectiveAnswerType === 'stuck_silence' || feedbackScore < 55;
          const interPhrasePauseMs = isHardMoment ? 650 : 450;

          // Voice consistency (Item 2): Determine voice source
          const isBrowserVoice = voiceAI.pinnedTtsProvider === 'browser-speech';
          const voiceSource = isBrowserVoice ? 'browser' : (data?.modelUsed === 'orpheus' ? 'orpheus' : 'edge');

          // Rule 10: Exactly ONE reaction per turn.
          // If a static backchannel clip fired this turn (turnsSinceLastBackchannelRef === 0),
          // do NOT speak the micro-reaction line — speak ONLY the question.
          const playedStaticClipThisTurn = turnsSinceLastBackchannelRef.current === 0;
          const sequenceToSpeak = (!playedStaticClipThisTurn && finalMicroToSpeak)
            ? [finalMicroToSpeak, continueQ]
            : [continueQ];

          await voiceAI.waitForBackchannel?.();
          if (speakSequenceCancelledRef.current) return;
          await speakSequence(sequenceToSpeak, {
            pauseMs: interPhrasePauseMs,
            onStart: () => {
              const playbackStartedAt = Date.now();
              actualReplyGapMs = playbackStartedAt - pauseConfirmedTime;
              lastSpeechToFirstAudioLatencyMs = playbackStartedAt - speechAnchor;
              logInterviewTelemetry("last_speech_to_first_audio_latency", {
                latencyMs: lastSpeechToFirstAudioLatencyMs,
                replyGapMs: actualReplyGapMs,
                questionIndex: questionIndexRef.current,
              });
            },
          });
          turnsSinceLastBackchannelRef.current += 1;

          // Candidate speech before playback cancels the provisional turn.
          if (speakSequenceCancelledRef.current) {
            console.log("[Interview] Audio playback cancelled by candidate speech resumption. Retaining current question and counter.");
            return;
          }

          const finalDecisionAction = data?.nextAction || nextTurnDecision.action;
          const staysOnSameTopic = finalDecisionAction === "follow_up" || finalDecisionAction === "clarification_response";
          if (staysOnSameTopic) {
            topicFollowUpCountRef.current =
              typeof data?.topicFollowUpCount === "number"
                ? data.topicFollowUpCount
                : nextTurnDecision.nextTopicFollowUpCount;
          } else {
            topicFollowUpCountRef.current = 0;
          }

          currentQuestionIdRef.current = data.questionMeta?.id || null;
          setCurrentQuestion(continueQ);
          if (!staysOnSameTopic) {
            setQuestionIndex((prev) => prev + 1);
          }
          voiceAI.resetVoicePinning?.();
          submittedQuestionKeyRef.current = null;
          setConversation((prev) => [
            ...prev,
            {
              role: "interviewer",
              content: continueQ,
              turnId,
              nextAction: finalDecisionAction,
              timestamp: Date.now(),
              answerType: effectiveAnswerType,
              quoteVerified: Boolean(data?.quoteVerified),
              evidenceQuote: data?.evidenceQuote || '',
              voiceSource,
              replyGapMs: actualReplyGapMs,
              turnIndex: questionIndexRef.current,
            },
          ]);

          logInterviewTelemetry("spoken_turn_telemetry", {
            turnIndex: questionIndexRef.current,
            answerType: effectiveAnswerType,
            turnAction: finalDecisionAction,
            quoteVerified: Boolean(data?.quoteVerified),
            evidenceQuote: data?.evidenceQuote || '',
            voiceSource,
            replyGapMs: actualReplyGapMs,
            latencyMs: lastSpeechToFirstAudioLatencyMs,
          });

          setInterviewerStatus("");
          handoffToCandidate();
        }
      } catch (error) {
        if (speakSequenceCancelledRef.current || error?.name === "AbortError") {
          console.log("[Interview] Follow-up request was cleanly aborted for speech resumption.");
          return;
        }
        const isOfflineDrop =
          (typeof navigator !== "undefined" && navigator.onLine === false) ||
          !isOnlineRef.current ||
          (!getHttpStatus(error) && /network|failed to fetch|offline|connection/i.test(String(error?.message || "")));
        if (isOfflineDrop && pendingFollowUpRef.current) {
          setLoading(false);
          updateLifecycle(INTERVIEW_LIFECYCLE.RECONNECTING, "connection_dropped_after_submit");
          return;
        }
        pendingFollowUpRef.current = null;
        submittedQuestionKeyRef.current = null;
        const statusCode = getHttpStatus(error);
        if (statusCode !== 401)
          logAPIError(
            "/api/company-interview/follow-up",
            "follow-up-catch",
            error,
            { stage: resolvedStage, questionIndex },
          );
        else
          console.warn(
            "[AI Interview API Warning] follow-up unauthorized; using local fallback feedback flow.",
          );

        const catchFollowUpFallbackByStage = {
          "DSA / Coding":
            "Can you tell me about the time and space complexity of your solution?",
          "System Design":
            "How would this design behave at 10x scale, and what would you change first?",
          Behavioral:
            "Can you share the specific action you took and what outcome it produced?",
          Technical: pickTechnicalFollowUpFallback(questionIndex),
          HR: "Can you give one concrete example that shows this about you?",
        };
        const catchAction = nextTurnDecision.action;
        const catchStaysOnSameTopic = catchAction === "follow_up" || catchAction === "clarification_response";
        let fallbackQ =
          catchFollowUpFallbackByStage[resolvedStage] ||
          pickTechnicalFollowUpFallback(questionIndex);
        if (catchAction === "clarification_response") {
          fallbackQ = `Good question — focus on the core requirements of "${String(activeQuestionText || "this prompt").slice(0, 90)}" and walk me through your approach.`;
        } else if (catchAction === "follow_up") {
          if (classifiedAnswerType === "off_topic") {
            fallbackQ = `Let's pause and bring that back to the question: ${String(activeQuestionText || "the original problem").slice(0, 140)}`;
          } else if (classifiedAnswerType === "partial" || classifiedAnswerType === "wrong") {
            const firstClause = String(rawAnswer || "")
              .split(/[.?!]/)[0]
              .trim()
              .split(/\s+/)
              .slice(0, 8)
              .join(" ");
            fallbackQ = isTradeOffFocus
              ? `You mentioned "${firstClause || "that approach"}" — what specific trade-offs or failure modes would you weigh against an alternative?`
              : firstClause.length >= 8
                ? `You mentioned "${firstClause}" — can you walk through the concrete mechanism and any edge cases behind that?`
                : `Can you clarify that part with a concrete example from how you would implement or verify it?`;
          }
        } else if (catchAction === "next_question" && isTradeOffFocus) {
          fallbackQ = pickTechnicalFollowUpFallback(questionIndex + 1);
        }

        const isInterviewOverFallback = catchAction === "complete" || (!catchStaysOnSameTopic && questionIndex >= totalQuestions);

        if (isInterviewOverFallback) {
          const closingFallback =
            "Great job today! Thank you for your time. We'll be in touch soon.";
          await voiceAI.prefetch(closingFallback);
          if (speakSequenceCancelledRef.current) return;
          setConversation((prev) => [
            ...prev,
            {
              role: "interviewer",
              content: closingFallback,
              turnId,
              nextAction: "complete",
              timestamp: Date.now(),
            },
          ]);
          setLoading(false);
          await speakInterviewerText(closingFallback);
          if (speakSequenceCancelledRef.current) return;
          setTimeout(() => endInterview(), 1500);
        } else {
          const sessionSeed = customAttemptIdRef.current || saveIdempotencyKeyRef.current || checkpointKeyRef.current || questionSetCode;
          const transitionPhrase = getConversationalTransition(65, resolvedStage, questionIndexRef.current, sessionSeed);
          const spokenFallback = transitionPhrase ? `${transitionPhrase} ${fallbackQ}` : fallbackQ;
          await voiceAI.prefetch(spokenFallback);
          setLoading(false);
          // Thinking pause even on fallback path
          await new Promise(r => setTimeout(r, 700 + Math.random() * 500));
          if (speakSequenceCancelledRef.current) return;
          await speakInterviewerText(spokenFallback);
          if (speakSequenceCancelledRef.current) {
            console.log("[Interview] Fallback speech cancelled by candidate resumption. Retaining question counter.");
            return;
          }
          if (catchStaysOnSameTopic) {
            topicFollowUpCountRef.current = nextTurnDecision.nextTopicFollowUpCount;
          } else {
            topicFollowUpCountRef.current = 0;
          }
          setConversation((prev) => [
            ...prev,
            {
              role: "interviewer",
              content: fallbackQ,
              turnId,
              nextAction: catchAction,
              answerType: classifiedAnswerType,
              timestamp: Date.now(),
            },
          ]);
          currentQuestionIdRef.current = null;
          setCurrentQuestion(fallbackQ);
          if (!catchStaysOnSameTopic) {
            setQuestionIndex((prev) => prev + 1);
          }
          submittedQuestionKeyRef.current = null;
          handoffToCandidate();
        }
      }
    } finally {
      isSendingRef.current = false;
    }
  };

  useEffect(() => {
    sendAnswerRef.current = sendAnswer;
    resumePendingSubmissionRef.current = () => {
      if (pendingFollowUpRef.current && !isSendingRef.current) {
        sendAnswerRef.current?.(false, pendingFollowUpRef.current.rawAnswer, { resumePendingTurn: true });
      }
    };
  }, [sendAnswer]);

  // Stable entry point for memoized children. `sendAnswer` closes over a lot
  // of changing state, so the ref always points at the newest implementation.
  const dispatchSendAnswer = useCallback(
    (...args) => sendAnswerRef.current?.(...args),
    [],
  );

  /* old stopSilenceHandling replaced below */

  const lastActivityTimestampRef = useRef(Date.now());
  useEffect(() => {
    lastActivityTimestampRef.current = Date.now();
  }, [code, userInput]);

  const hasRecentSpeech = useCallback(() => {
    const hasTranscript =
      stateRefs.current.transcript.trim().length > 0 ||
      (voiceAI.interimText || "").trim().length > 0 ||
      (voiceAI.transcript || "").trim().length > 0;
    // 5-second window: natural pauses between thoughts are 3-5 seconds
    const recentAudio = Date.now() - lastSpeechTimestampRef.current < 5000;
    // Typing or code edits don't count as silence (active within last 15s)
    const recentActivity = Date.now() - lastActivityTimestampRef.current < 15000;
    return hasTranscript || recentAudio || recentActivity;
  }, [voiceAI.interimText, voiceAI.transcript]);

  // Latest interview context for the hint endpoint. Kept in a ref so the
  // silence-timer callback below stays stable across conversation updates.
  const hintContextRef = useRef({});
  const hintRequestedForRef = useRef("");
  const hintInFlightRef = useRef(false);
  useEffect(() => {
    hintContextRef.current = {
      currentQuestion,
      targetCompany,
      targetRole,
      interviewType,
      conversation,
    };
  }, [currentQuestion, targetCompany, targetRole, interviewType, conversation]);

  const requestHint = useCallback(async (requestedTier = 1) => {
    const context = hintContextRef.current || {};
    const questionText = String(context.currentQuestion || "").trim();
    if (!questionText || hintInFlightRef.current) return;
    const reqKey = `${questionText}:t${requestedTier}`;
    if (hintRequestedForRef.current === reqKey) return;
    hintRequestedForRef.current = reqKey;
    hintInFlightRef.current = true;
    try {
      let res = await authFetch("/api/interview/tiered-hint", {
        method: "POST",
        body: JSON.stringify({
          tier: requestedTier,
          interviewType: context.interviewType || "dsa",
          stage: (STAGE_API_MAP[context.interviewType] || "Technical").toLowerCase(),
          problemStatement: questionText,
          currentQuestion: questionText,
        }),
      });

      if (!res.ok) {
        res = await authFetch("/api/company-interview/hint", {
          method: "POST",
          body: JSON.stringify({
            company: context.targetCompany || "Google",
            role: context.targetRole || "Software Engineer",
            stage: STAGE_API_MAP[context.interviewType] || "Technical",
            tier: requestedTier,
            currentQuestion: questionText,
            conversationHistory: (context.conversation || [])
              .filter(
                (m) =>
                  m.role === "interviewer" ||
                  m.role === "candidate" ||
                  m.role === "clarification-question",
              )
              .slice(-6)
              .map((m) => ({
                role: m.role === "interviewer" ? "interviewer" : "candidate",
                content: m.content,
              })),
          }),
        });
      }

      if (!res.ok) return;
      const data = await res.json();
      const hintText = String(
        data?.hint ||
        data?.suggestion ||
        data?.thoughtStarter ||
        data?.message ||
        ""
      ).trim();

      // Don't pop a hint over an answer that has already started.
      if (hintText && !hasRecentSpeech()) {
        setActiveHint({
          isHint: true,
          hintTier: data?.hintTier ?? data?.tier ?? requestedTier,
          title: data?.title || (requestedTier === 0 ? "Thought Starter" : undefined),
          hintMessage: hintText,
          options: data?.options || data?.approachOptions,
          bullets: data?.bullets || data?.guidanceBullets || data?.scaffolding?.steps,
        });
      }
    } catch {
      // Hints are best-effort; a failure must never interrupt the interview.
    } finally {
      hintInFlightRef.current = false;
    }
  }, [hasRecentSpeech]);

  // Proactive suggestion during candidate turn (triggers Tier 0 thought starter when candidate is silent/thinking)
  const triggerProactiveThoughtStarter = useCallback(async ({ force = false } = {}) => {
    if (!force && (!isListeningRef.current || hasRecentSpeech())) return;
    if (activeHint) return;
    const context = hintContextRef.current || {};
    const questionText = String(context.currentQuestion || "").trim();
    const resolvedStage = STAGE_API_MAP[context.interviewType] || stageLabel || "Technical";
    const normStage = String(stageLabel || context.interviewType || "").toLowerCase();

    let templateKey = "default";
    if (normStage.includes("intake")) templateKey = "intake";
    else if (normStage.includes("warmup") || normStage.includes("warm-up")) templateKey = "warmup";
    else if (normStage.includes("challenge")) templateKey = "challenge";
    else if (normStage.includes("followup") || normStage.includes("follow-up")) templateKey = "followup";
    else if (normStage.includes("system") || normStage.includes("design")) templateKey = "system-design";
    else if (normStage.includes("coding") || normStage.includes("dsa")) templateKey = "coding";
    else if (normStage.includes("technical") || normStage.includes("tech")) templateKey = "technical";

    const fallbackStarter = STAGE_THOUGHT_STARTERS[templateKey] || STAGE_THOUGHT_STARTERS.default;

    // First attempt to fetch live proactive suggestion from backend
    try {
      let res = await authFetch("/api/interview/suggestion", {
        method: "POST",
        body: JSON.stringify({
          interviewType: context.interviewType || "dsa",
          stage: resolvedStage.toLowerCase(),
          tier: 0,
          currentQuestion: questionText,
          problemStatement: questionText,
        }),
      });

      if (!res.ok) {
        res = await authFetch("/api/company-interview/suggestion", {
          method: "POST",
          body: JSON.stringify({
            company: context.targetCompany || "Google",
            role: context.targetRole || "Software Engineer",
            stage: resolvedStage,
            tier: 0,
            currentQuestion: questionText,
            conversationHistory: (context.conversation || [])
              .filter((m) => m.role === "interviewer" || m.role === "candidate")
              .slice(-4)
              .map((m) => ({ role: m.role, content: m.content })),
          }),
        });
      }

      if (res.ok) {
        const data = await res.json();
        const msg = String(
          data?.hint ||
          data?.suggestion ||
          data?.thoughtStarter ||
          data?.suggestions?.thoughtStarter ||
          ""
        ).trim();

        if (msg && (force || (!hasRecentSpeech() && isListeningRef.current))) {
          setActiveHint({
            isHint: true,
            hintTier: 0,
            title: data?.title || "Thought Starter",
            hintMessage: msg,
            options: data?.options || data?.approachOptions || data?.suggestions?.approachOptions,
            bullets: data?.bullets || data?.suggestions?.scaffolding?.steps || fallbackStarter.bullets,
            source: "proactive_silence",
          });
          logInterviewTelemetry("proactive_thought_starter_shown", {
            stage: resolvedStage,
            questionIndex: questionIndexRef.current,
            tier: 0,
            source: "api",
          });
          return;
        }
      }
    } catch {
      // Best-effort; fall back to structured stage template
    }

    if (force || (!hasRecentSpeech() && isListeningRef.current)) {
      setActiveHint({
        isHint: true,
        hintTier: 0,
        title: "Thought Starter",
        hintMessage: fallbackStarter.message,
        bullets: fallbackStarter.bullets,
        source: "proactive_silence",
      });
      logInterviewTelemetry("proactive_thought_starter_shown", {
        stage: resolvedStage,
        questionIndex: questionIndexRef.current,
        tier: 0,
        source: "template",
      });
    }
  }, [hasRecentSpeech, activeHint, stageLabel]);

  const clearAllSilenceTimers = useCallback(() => {
    if (proactiveSuggestionTimerRef.current) {
      clearTimeout(proactiveSuggestionTimerRef.current);
      proactiveSuggestionTimerRef.current = null;
    }
    if (silenceStageTimerRef.current) {
      clearTimeout(silenceStageTimerRef.current);
      silenceStageTimerRef.current = null;
    }
    if (silenceNudgeTimerRef.current) {
      clearTimeout(silenceNudgeTimerRef.current);
      silenceNudgeTimerRef.current = null;
    }
    if (silenceCheckInTimerRef.current) {
      clearTimeout(silenceCheckInTimerRef.current);
      silenceCheckInTimerRef.current = null;
    }
    if (silenceAutoAdvanceTimerRef.current) {
      clearTimeout(silenceAutoAdvanceTimerRef.current);
      silenceAutoAdvanceTimerRef.current = null;
    }
    if (wrapUpTimerRef.current) {
      clearTimeout(wrapUpTimerRef.current);
      wrapUpTimerRef.current = null;
    }
  }, []);

  const stopSilenceHandling = useCallback(() => {
    clearAllSilenceTimers();
    setCheckInActive(false);
  }, [clearAllSilenceTimers]);

  const startSilenceHandling = useCallback(() => {
    stopSilenceHandling();
    if (phase !== "interview" || aiSpeaking || awaitingAnswer || loading) return;

    const modeConfig = getModeConfig(pacingMode);
    const isTechnicalStage = /tech|dsa|coding|system[-_\s]?design/i.test(interviewType || stageLabel || "");
    const autoAdvanceMs = isTechnicalStage ? 60000 : modeConfig.autoAdvanceMs;
    const nudgeMs = isTechnicalStage ? 30000 : modeConfig.nudgeMs;

    // 0. Proactive suggestion timer during candidate turn (triggers Tier 0 thought starter when candidate is silent/thinking)
    const stageSilenceThreshold = getStageSilenceThreshold(stageLabel, interviewType, pacingMode);
    proactiveSuggestionTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current || hasRecentSpeech()) return;
      triggerProactiveThoughtStarter();
    }, stageSilenceThreshold);

    // 1. Nudge timer (hint offered before auto-advance)
    silenceNudgeTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current || hasRecentSpeech()) return;
      setSilenceStage(1);
      const now = Date.now();
      const cooldown = typeof SILENCE_PROMPT_COOLDOWN_MS === 'number' ? SILENCE_PROMPT_COOLDOWN_MS : 15000;
      if (now - lastSilencePromptTimeRef.current >= cooldown) {
        lastSilencePromptTimeRef.current = now;
        setInterviewerStatus(getSilencePrompt(interviewType, 0));
      }
      logInterviewTelemetry("nudge_shown", { questionIndex, mode: pacingMode });
      requestHint(1);
    }, nudgeMs);

    // 2. Interactive check-in timer
    silenceCheckInTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current || hasRecentSpeech()) return;
      setSilenceStage(2);
      setCheckInActive(true);
      logInterviewTelemetry("checkin_shown", { questionIndex, mode: pacingMode });
    }, Math.min(nudgeMs + 15000, autoAdvanceMs - 10000));

    // 3. Graceful auto-advance timer (~60s for technical after hint)
    silenceAutoAdvanceTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current || isSendingRef.current) return;
      if (hasRecentSpeech()) {
        // Active typing, coding, or speech detected — reschedule
        startSilenceHandling();
        return;
      }
      const currentText = (stateRefs.current.transcript || "").trim();
      logInterviewTelemetry("silence_timeout", { questionIndex, mode: pacingMode, hasPartial: Boolean(currentText) });
      if (currentText.length >= 2) {
        sendAnswerRef.current?.(false, currentText, { submissionType: "timeout_partial", answerType: "partial", reason: "silence_timeout" });
      } else {
        sendAnswerRef.current?.(true, null, {
          submissionType: "timeout_empty",
          answerType: "stuck_silence",
          reason: "silence_timeout",
          stuckNotice: "Let's move on.",
        });
      }
    }, autoAdvanceMs);

    // 4. Soft wrap-up warning timer (at 150s of answering)
    wrapUpTimerRef.current = setTimeout(() => {
      if (isListeningRef.current && !isSendingRef.current) {
        setWrapUpWarning(true);
      }
    }, modeConfig.softWrapUpMs);
  }, [
    phase,
    aiSpeaking,
    awaitingAnswer,
    loading,
    pacingMode,
    interviewType,
    hasRecentSpeech,
    stopSilenceHandling,
    questionIndex,
    requestHint,
    triggerProactiveThoughtStarter,
    stageLabel,
  ]);

  const requestNeedAMoment = useCallback(() => {
    const modeConfig = getModeConfig(pacingMode);
    if (needAMomentCount >= modeConfig.maxNeedAMoment) return false;
    setNeedAMomentCount((prev) => prev + 1);
    setCheckInActive(false);
    setInterviewerStatus("Take your time — extra 30s added.");
    logInterviewTelemetry("need_moment_clicked", {
      questionIndex,
      remaining: modeConfig.maxNeedAMoment - (needAMomentCount + 1),
    });

    // Reset silence timers with extended +30s window
    stopSilenceHandling();
    silenceAutoAdvanceTimerRef.current = setTimeout(() => {
      if (!isListeningRef.current || isSendingRef.current) return;
      const currentText = (stateRefs.current.transcript || "").trim();
      if (currentText.length >= 2) {
        sendAnswerRef.current?.(false, currentText, { submissionType: "timeout_partial", reason: "silence_timeout" });
      } else {
        sendAnswerRef.current?.(true, null, {
          submissionType: "timeout_empty",
          reason: "silence_timeout",
          stuckNotice: "Let's move on.",
        });
      }
    }, modeConfig.needAMomentMs + 10000);

    return true;
  }, [needAMomentCount, pacingMode, questionIndex, stopSilenceHandling]);

  const repeatCurrentQuestion = useCallback(async () => {
    if (!currentQuestion) return;
    stopVoiceRecording();
    stopSilenceHandling();
    setCheckInActive(false);
    setNeedAMomentCount(0);
    logInterviewTelemetry("repeat_question", { questionIndex });
    await speakInterviewerText(currentQuestion);
    handoffToCandidate();
  }, [
    currentQuestion,
    questionIndex,
    speakInterviewerText,
    handoffToCandidate,
    stopVoiceRecording,
    stopSilenceHandling,
  ]);

  const skipCurrentQuestion = useCallback(() => {
    logInterviewTelemetry("user_skip", { questionIndex });
    stopSilenceHandling();
    sendAnswerRef.current?.(true, null, {
      submissionType: "voluntary_skip",
      answerType: "skipped",
      reason: "user_skipped",
      noScore: true,
    });
  }, [questionIndex, stopSilenceHandling]);

  const handleDoneAnswering = useCallback(() => {
    stopSilenceHandling();
    voiceAI.submitAnswer(true, { submissionType: "user_done" });
  }, [stopSilenceHandling, voiceAI]);

  useEffect(() => {
    // Don't nudge or skip while the candidate is composing a typed answer,
    // or while the AI is responding, loading, or awaiting evaluation.
    if (isListening && !transcript.trim() && !userInput.trim() && !aiSpeaking && !awaitingAnswer && !loading)
      startSilenceHandling();
    else stopSilenceHandling();
  }, [
    isListening,
    transcript,
    userInput,
    aiSpeaking,
    awaitingAnswer,
    loading,
    startSilenceHandling,
    stopSilenceHandling,
  ]);

  const endInterview = useCallback((completionReason = "user_ended") => {
    clearInterval(timerRef.current);
    clearInterval(questionTimerRef.current);
    if (silenceStageTimerRef.current)
      clearTimeout(silenceStageTimerRef.current);
    stopVoiceRecording();
    speakSequenceCancelledRef.current = true;
    voiceAI.interrupt();
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setAiSpeaking(false);
    setAwaitingAnswer(false);
    setShowEndConfirm(false);
    setIsPaused(false);
    isPausedRef.current = false;
    pauseStartRef.current = null;
    setInterviewerStatus("");
    voiceAI.cleanup();
    try {
      const stats = voiceAI.getAnalytics();
      console.info("[AI Interview] Voice analytics:", stats);
    } catch { /* empty */ }
    clearSavedSession();
    if (questionSetCode && customAttemptIdRef.current) {
      authFetch(`/api/company-interview/attempt/${customAttemptIdRef.current}/terminate`, {
        method: "POST",
        body: JSON.stringify({ reason: completionReason }),
      }).catch((error) => {
        console.error("[Interview] Failed to finalize custom attempt:", error.message);
      });
    }
    setAnalysisLoading(true);
    setPhase("summary");
    phaseRef.current = "summary";
  }, [authFetch, clearSavedSession, questionSetCode, stopVoiceRecording, voiceAI]);

  const togglePause = useCallback(() => {
    if (isPaused) {
      if (pauseStartRef.current) {
        setTotalPauseTime(
          (prev) => prev + (Date.now() - pauseStartRef.current),
        );
        pauseStartRef.current = null;
      }
      setIsPaused(false);
      setInterviewerStatus("");
      if (!isListeningRef.current) startVoiceRecording();
    } else {
      pauseStartRef.current = Date.now();
      setIsPaused(true);
      setInterviewerStatus("Interview paused");
      stopVoiceRecording();
      voiceAI.interrupt();
      speakSequenceCancelledRef.current = true;
      if (ttsAudioRef.current) ttsAudioRef.current.pause();
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    }
  }, [isPaused, startVoiceRecording, stopVoiceRecording, voiceAI]);

  const endInterviewRef = useRef(null);
  const scheduledBudgetWarned5MinRef = useRef(false);
  const scheduledBudgetWarned1MinRef = useRef(false);

  useEffect(() => {
    endInterviewRef.current = endInterview;
  }, [endInterview]);

  useEffect(() => {
    if (phase !== "interview" || isPaused) return;

    // Check fixed schedule time budget if configured
    if (customQuestionSet?.scheduledAt) {
      const scheduledDurationMinutes = Number(customQuestionSet.scheduledDurationMinutes) || 45;
      const scheduledBudgetSeconds = scheduledDurationMinutes * 60;
      const remainingSeconds = scheduledBudgetSeconds - elapsed;

      if (remainingSeconds <= 300 && remainingSeconds > 290 && !scheduledBudgetWarned5MinRef.current) {
        scheduledBudgetWarned5MinRef.current = true;
        setInterviewerStatus("⚠️ 5 minutes remaining in this scheduled session");
        playWarningChime(speakerMuted);
        setTimeout(() => setInterviewerStatus(""), 5000);
      }

      if (remainingSeconds <= 60 && remainingSeconds > 50 && !scheduledBudgetWarned1MinRef.current) {
        scheduledBudgetWarned1MinRef.current = true;
        setInterviewerStatus("⚠️ 1 minute remaining — finalizing session");
        playWarningChime(speakerMuted);
        setTimeout(() => setInterviewerStatus(""), 5000);
      }

      if (elapsed >= scheduledBudgetSeconds) {
        console.info(
          `[AI Interview] Scheduled session duration expired (${scheduledDurationMinutes}m). Auto-ending interview.`,
        );
        if (endInterviewRef.current) endInterviewRef.current("scheduled_time_expired");
        return;
      }
    }

    const resolvedStage = STAGE_MAP[interviewType] || "Technical";
    const totalBudget = totalQuestions * getQuestionTimeLimit(resolvedStage);
    if (elapsed >= totalBudget) {
      console.info(
        `[AI Interview] Global timer expired (${formatTime(totalBudget)}). Auto-ending interview.`,
      );
      if (endInterviewRef.current) endInterviewRef.current();
    }
  }, [elapsed, phase, isPaused, interviewType, totalQuestions, customQuestionSet?.scheduledAt, customQuestionSet?.scheduledDurationMinutes, speakerMuted]);

  const toggleMic = useCallback(() => {
    if (isPausedRef.current) return;
    if (isListening) {
      // Finish capture and let the candidate review/edit before sending.
      voiceAI.submitAnswer(false, { submissionType: "user_done" });
    } else {
      startVoiceRecording();
    }
  }, [isListening, startVoiceRecording, voiceAI]);

  const toggleCamera = useCallback(() => {
    if (cameraOn && streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
    }
    setCameraOn((prev) => !prev);
  }, [cameraOn, streamRef, videoRef]);

  const handleVoiceInput = useCallback(() => {
    if (isListening) {
      voiceAI.submitAnswer(false, { submissionType: "user_done" });
    } else if (!isPausedRef.current) {
      startVoiceRecording();
    }
  }, [isListening, startVoiceRecording, voiceAI]);

  const handleAskQuestion = useCallback(
    async (question) => {
      const trimmedQuestion = String(question || "").trim();
      if (!trimmedQuestion) return;

      setAwaitingAnswer(false);
      setUserInput("");
      setTranscript("");
      if (isListeningRef.current) stopVoiceRecording();

      setInterviewerStatus("Clarifying...");
      let spokenClarification = currentQuestion
        ? `Good clarification. Focus on the core constraints and walk me through your reasoning. I'll repeat the question: ${currentQuestion}`
        : "Good clarification. Please proceed with your reasoning and assumptions.";
      let textClarification = spokenClarification;

      try {
        const clarifyRes = await authFetch("/api/company-interview/clarify", {
          method: "POST",
          body: JSON.stringify({
            clarificationQuestion: trimmedQuestion,
            currentQuestion,
            context: stageLabel,
            company: targetCompany || "Google",
            role: targetRole || "Software Engineer",
            stage: stageLabel,
          }),
        });
        if (clarifyRes.ok) {
          const clarifyData = await clarifyRes.json();
          textClarification = clarifyData.clarification || textClarification;
          spokenClarification = clarifyData.spokenClarification || textClarification;
          if (clarifyData.restateQuestion && currentQuestion) {
            spokenClarification = `${spokenClarification} To restate: ${currentQuestion}`;
          }
        }
      } catch {
        // Fallback to local default
      }
      setInterviewerStatus("");

      setConversation((prev) => [
        ...prev,
        {
          // Deliberately not "candidate": /evaluate treats any candidate turn
          // after an interviewer question as the answer, which would replace
          // the real answer with this clarifying question.
          role: "clarification-question",
          content: trimmedQuestion,
          timestamp: Date.now(),
          isClarificationQuestion: true,
        },
        {
          role: "clarification",
          content: textClarification,
          timestamp: Date.now(),
        },
      ]);

      await speakInterviewerText(spokenClarification);
      handoffToCandidate();
    },
    [
      currentQuestion,
      stageLabel,
      targetCompany,
      targetRole,
      handoffToCandidate,
      speakInterviewerText,
      stopVoiceRecording,
      setTranscript,
    ],
  );

  // Live Code Review During Coding Questions (Phase 7A)
  useEffect(() => {
    const isCodingStage = stageLabel === "DSA / Coding" || interviewType === "coding" || interviewType === "dsa";
    if (!isCodingStage) return;
    if (!code || code.trim().length < 25 || loading || isListening || aiSpeaking) return;
    if (liveCodeReviewCountRef.current >= 2) return;
    if (code === lastLiveCodeReviewedRef.current) return;

    const timer = setTimeout(async () => {
      if (loading || isListening || aiSpeaking || liveCodeReviewCountRef.current >= 2) return;
      lastLiveCodeReviewedRef.current = code;
      try {
        const res = await authFetch("/api/company-interview/code-review-live", {
          method: "POST",
          body: JSON.stringify({
            code,
            language,
            currentQuestion,
            company: targetCompany || "Google",
            role: targetRole || "Software Engineer",
          }),
        });
        if (!res.ok) return;
        const d = await res.json();
        if (d?.observation && !aiSpeaking && !isListeningRef.current) {
          liveCodeReviewCountRef.current += 1;
          await speakInterviewerText(d.observation);
        }
      } catch {
        // Silent fallback
      }
    }, 8000);

    return () => clearTimeout(timer);
  }, [code, stageLabel, interviewType, loading, isListening, aiSpeaking, currentQuestion, language, targetCompany, targetRole, speakInterviewerText]);

  // Session Quality & Interview Realism Score (Phase 8C)
  const calculateRealismScore = useCallback(() => {
    const candidateTurns = conversation.filter((m) => m.role === "candidate" && !m.isSkipped);
    if (candidateTurns.length === 0) return 75;

    let score = 95;
    const lengths = candidateTurns.map((t) => (t.content || "").split(/\s+/).filter(Boolean).length);
    const shortAnswers = lengths.filter((l) => l < 18).length;
    score -= shortAnswers * 5;

    const fillers = Number(intelligence?.totalFillers || 0);
    if (fillers > 8) score -= Math.min(15, (fillers - 8) * 2);

    const completedRatio = Math.min(1, questionIndexRef.current / (totalQuestions || 1));
    score = Math.round(score * (0.6 + 0.4 * completedRatio));

    return Math.max(45, Math.min(98, score));
  }, [conversation, intelligence?.totalFillers, totalQuestions]);

  const startAnswer = useCallback(() => {
    setAwaitingAnswer(false);
    if (isPausedRef.current) return;
    if (!isListeningRef.current) startVoiceRecording();
  }, [startVoiceRecording]);

  const continueAnswer = useCallback(() => {
    if (isPausedRef.current) return;
    setAnswerReview(false);
    setCandidateTurnActive(true);
    candidateTurnActiveRef.current = true;
    startVoiceRecording();
  }, [startVoiceRecording]);

  const actions = useMemo(() => ({
    fetchNextQuestion,
    setPhase,
    setInterviewType,
    setRealtimeMode,
    setInterviewerGender,
    setActiveTab,
    setLanguage,
    setCode,
    setNotes,
    setElapsed,
    setIsPaused,
    setTotalPauseTime,
    setCurrentQuestion,
    setQuestionIndex,
    setTotalQuestions,
    setStageLabel,
    setStagePlan,
    setLoading,
    setConsecutiveSilentQuestions,
    setScoreCue,
    setActiveHint,
    setAnalysisLoading,
    setCameraOn,
    setBookmarked,
    setSpeakerMuted,
    setChatOpen,
    setConversation,
    setUserInput,
    setInterviewerStatus,
    setSilenceStage,
    setInterviewerMood,
    setRealisticJitter,
    setWhiteboardSnapshot,
    setSetupStep,
    setExperienceLevel,
    setTargetRole: updateTargetRole,
    setTargetCompany: updateTargetCompany,
    setCompanySearch,
    setCompanyTab,
    setResumeFile,
    setActiveResumeContext,
    clearResumeContext,
    setResumeParseError,
    setResultTab,
    setAnalysisResult,
    setExpandedMoment,
    setCaptionsOn,
    setWorkspacePanelOpen,
    setWorkspaceDropdownOpen,
    setQuestionSetPasscode,
    setCandidateEmail,
    setCandidateName,
    setQuestionSetAccessError,
    setSavedSession,
    retryCustomSubmission: submitCustomInterview,
    reconnectSession,
    handleSessionErrorAction,
    retryAnalysis: generateAnalysis,
    setMicOn,
    setInterviewerVideoReady,
    setInterviewerVisibleMode,
    setTranscript,
    clearSavedSession,
    restoreSession,
    setShowEndConfirm,
    setCameraError,
    setAwaitingAnswer,
    handleLanguageChange,
    handleReset,
    startInterview,
    sendAnswer: dispatchSendAnswer,
    endInterview,
    togglePause,
    toggleMic,
    toggleCamera,
    handleVoiceInput,
    setPacingMode,
    requestNeedAMoment,
    repeatCurrentQuestion,
    skipCurrentQuestion,
    handleDoneAnswering,
    setCheckInActive,
    startVoiceRecording,
    stopVoiceRecording,
    handleAskQuestion,
    startAnswer,
    continueAnswer,
    speakInterviewerText,
    speakSequence,
    stopSilenceHandling,
    startSilenceHandling,
    logAPIError,
    createHttpError,
    getHttpStatus,
    handleInterviewerTimeUpdate,
    handleInterviewerLoadedMetadata,
    handleInterviewerCanPlay,
    triggerProactiveThoughtStarter,
    setCurrentDifficulty,
    setAdaptiveNotice,
    setFocusArea,
    startFocusedRound: (skillName) => {
      setFocusArea(String(skillName || "").trim());
      setPhase("lobby");
      phaseRef.current = "lobby";
      setSetupStep(5);
      setElapsed(0);
      setConversation([]);
      setQuestionIndex(0);
      setAnalysisResult(null);
      setTranscript("");
      setUserInput("");
      pendingFollowUpRef.current = null;
      pendingEvalsRef.current = [];
      recordedTurnsRef.current = new Set();
      cancelledTurnIdsRef.current = new Set();
    },
    requestHint,
  }), [
    fetchNextQuestion,
    updateTargetRole,
    updateTargetCompany,
    clearResumeContext,
    submitCustomInterview,
    reconnectSession,
    handleSessionErrorAction,
    generateAnalysis,
    clearSavedSession,
    restoreSession,
    handleLanguageChange,
    handleReset,
    startInterview,
    dispatchSendAnswer,
    endInterview,
    togglePause,
    toggleMic,
    toggleCamera,
    handleVoiceInput,
    setPacingMode,
    requestNeedAMoment,
    repeatCurrentQuestion,
    skipCurrentQuestion,
    handleDoneAnswering,
    startVoiceRecording,
    stopVoiceRecording,
    handleAskQuestion,
    startAnswer,
    continueAnswer,
    speakInterviewerText,
    speakSequence,
    stopSilenceHandling,
    startSilenceHandling,
    logAPIError,
    createHttpError,
    getHttpStatus,
    handleInterviewerTimeUpdate,
    handleInterviewerLoadedMetadata,
    handleInterviewerCanPlay,
  ]);

  return {
    state: {
      phase,
      interviewType,
      realtimeMode,
      interviewerGender,
      activeTab,
      language,
      code,
      lineCount,
      elapsed,
      isPaused,
      totalPauseTime,
      questionElapsed,
      currentQuestion,
      questionIndex,
      totalQuestions,
      stageLabel,
      stagePlan,
      loading,
      consecutiveSilentQuestions,
      scoreCue,
      activeHint,
      currentDifficulty,
      adaptiveNotice,
      analysisLoading,
      cameraOn,
      bookmarked,
      speakerMuted,
      micOn,
      candidateTurnActive,
      interviewerVideoReady,
      interviewerVisibleMode,
      aiSpeaking,
      transcript,
      silenceCountdown: voiceAI.silenceCountdown || 0,
      chatOpen,
      conversation,
      userInput,
      interviewerStatus,
      silenceStage,
      pacingMode,
      needAMomentCount,
      degradationMode,
      speculationAllowed,
      maxNeedAMoment: getModeConfig(pacingMode).maxNeedAMoment,
      checkInActive,
      wrapUpWarning,
      micWarning: voiceAI.micWarning,
      voiceState: voiceAI.voiceState,
      notes,
      savedSession,
      isOnline,
      lifecycleState,
      sessionLifecycle: lifecycleState,
      sessionError,
      INTERVIEW_LIFECYCLE,
      cameraError,
      showEndConfirm,
      awaitingAnswer,
      answerReview,
      setupStep,
      experienceLevel,
      targetRole,
      targetCompany,
      companySearch,
      companyTab,
      resumeFile,
      activeResumeContext,
      resumeParseError,
      resultTab,
      analysisResult,
      expandedMoment,
      captionsOn,
      workspacePanelOpen,
      workspaceDropdownOpen,
      questionSetCode,
      focusArea,
      isVoiceOnly,
      hasPendingSubmission: Boolean(pendingFollowUpRef.current),
      customQuestionSet,
      questionSetLoading,
      questionSetError,
      questionSetAccessError,
      questionSetPasscode,
      candidateEmail,
      candidateName,
      submissionStatus,
      attemptId: customAttemptIdRef.current,
      isSessionRecovered,
      interviewerMood,
      realisticJitter,
      whiteboardSnapshot,
      realismScore: calculateRealismScore(),
      tabSwitchCount: tabSwitchCountRef.current,
      pasteCount: pasteCountRef.current,
      proctoringSnapshots: proctoringSnapshotsRef.current,
      rollingScores: rollingScoresRef.current,
    },
    refs: {
      voiceHookRef,
      sendAnswerRef,
      isListeningRef,
      isSendingRef,
      ttsAudioRef,
      chatEndRef,
      silenceStageTimerRef,
      proactiveSuggestionTimerRef,
      currentDifficultyRef,
      stateRefs,
      tabSwitchCountRef,
      pasteCountRef,
      proctoringSnapshotsRef,
      questionIndexRef,
      rollingScoresRef,
      timerRef,
      questionTimerRef,
      pauseStartRef,
      countdownWarnedRef,
      speakSequenceCancelledRef,
      streamRef,
      interviewerSpeakingVideoRef,
      interviewerListeningVideoRef,
      interviewerPlaybackRef,
      interviewerTargetModeRef,
      videoRef,
    },
    actions,
    voiceAI,
    intelligence,
    isListening,
  };
}

export { classifyCandidateAnswer };
export default useInterviewSession;
