import { lazy, Suspense } from 'react';
import { Mic, MicOff, Video, VideoOff, MessageSquare, Phone, Send, Clock, Users, Sparkles, ChevronRight, BarChart3, Volume2, X, Lightbulb, Brain, Zap, Timer, Eye, Code2 } from 'lucide-react';
import EmotionDetector from '../../components/EmotionDetector';
import AICopilot from '../../components/AICopilot';
import ProctoringManager from '../../components/ProctoringManager';

const CodeEditorPanel = lazy(() => import('../../components/CodeEditorPanel'));

export default function CompanyInterviewRoom({
  AUTO_SUBMIT_COUNTDOWN_SECONDS,
  accumulatedTranscriptRef,
  aiSpeaking,
  aiSpeechCaption,
  autoSendCountdown,
  cameraOn,
  captionsEndRef,
  chatEndRef,
  chatOpen,
  codeEditorOpen,
  codeFeedback,
  companyLogo,
  companyName,
  config,
  conversation,
  copilotOpen,
  currentQuestion,
  difficultyLevel,
  editorCode,
  editorLanguage,
  emotionEnabled,
  emotionMetrics,
  endInterview,
  formatTime,
  getAuthHeaders,
  handleVideoRef,
  hintData,
  hintLoading,
  interimText,
  interviewRuntimeMode,
  interviewerName,
  interviewerStatus,
  isListening,
  isListeningRef,
  isTranscribing,
  latestUserInputRef,
  loading,
  micOn,
  phase,
  proctoringEnabled,
  proctoringViolations,
  questionCount,
  questionTransition,
  requestHint,
  runtimeStrategy,
  sendAnswer,
  setChatOpen,
  setCodeEditorOpen,
  setCopilotOpen,
  setEditorCode,
  setEditorLanguage,
  setEmotionEnabled,
  setEmotionMetrics,
  setHintData,
  setProctoringViolations,
  setUserInput,
  silenceStage,
  speakText,
  speechFeedback,
  stream,
  tabFocused,
  thinkTimeLeft,
  timerDisplaySeconds,
  toggleCamera,
  toggleListening,
  toggleMic,
  totalQuestions,
  transcript,
  user,
  userInput,
  videoRef,
}) {
  return (
<div className="ci-interview-page">
    {/* ── Top Navigation Bar ── */}
    <div className="ci-topbar">
        <div className="ci-topbar-left">
            <span className="ci-company-logo">{companyLogo}</span>
            <div className="ci-breadcrumb">
                <span className="ci-breadcrumb-company">{companyName}</span>
                <ChevronRight size={11} className="ci-breadcrumb-sep" />
                <span className="ci-breadcrumb-info">{config.role} · {config.stage}</span>
            </div>
        </div>

        <div className="ci-topbar-center">
            <div className="ci-mode-badge">
                <Zap size={12} />
                {config.format === 'voice' ? 'Voice Interview' : 'Text Interview'} · {config.difficulty}
            </div>
            <div className="ci-mode-badge" style={{ marginLeft: 8 }}>
                {interviewRuntimeMode === 'full_realtime' ? '⚡ Full Real-Time' : '🔁 Hybrid Rollout'}
            </div>
            <div className="ci-mode-badge" style={{ marginLeft: 8 }}>
                {runtimeStrategy || 'runtime: n/a'}
            </div>
        </div>


        {/* Recording + Connection + Participants indicators */}
        <div className="ci-topbar-right">
            <div className="ci-recording-badge">
                <span className="ci-rec-dot" />
                REC
            </div>
            <div className="ci-connection-badge">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                    <rect x="2" y="16" width="4" height="6" rx="1" fill="#22c55e" />
                    <rect x="8" y="11" width="4" height="11" rx="1" fill="#22c55e" />
                    <rect x="14" y="6" width="4" height="16" rx="1" fill="#22c55e" />
                    <rect x="20" y="2" width="4" height="20" rx="1" fill="#22c55e" opacity="0.3" />
                </svg>
                <span>Good</span>
            </div>
            <div className="ci-participants-badge">
                <Users size={12} />
                <span>2</span>
            </div>
            <div className="ci-timer">
                <Clock size={14} />
                {formatTime(timerDisplaySeconds)}
            </div>
            {questionCount > 0 && (
                <div className="ci-progress-dots">
                    {Array.from({ length: totalQuestions }).map((_, i) => (
                        <div
                            key={i}
                            className={`ci-progress-dot ${i < questionCount - 1 ? 'completed' : i === questionCount - 1 ? 'active' : ''}`}
                        />
                    ))}
                </div>
            )}
            {/* Score hidden during interview for immersion — shown in summary */}
            {difficultyLevel && (
                <div className="ci-difficulty-badge">
                    {difficultyLevel === 'hard' ? '🔥' : difficultyLevel === 'easy' ? '📉' : '📊'}
                    {difficultyLevel === 'hard' ? 'Ramping Up' : difficultyLevel === 'easy' ? 'Adjusting' : 'Steady'}
                </div>
            )}
            <div className="ci-user-avatar-topbar">
                {user?.user_metadata?.full_name?.[0] || '👤'}
            </div>
        </div>
    </div>

    {/* ── Status Bar with contextual interviewer status ── */}
    <div className="ci-status-bar">
        <Sparkles size={14} />
        <span className="ci-status-text">
            {aiSpeaking
                ? `${companyName} interviewer is speaking...`
                : loading
                    ? (interviewerStatus || 'Reviewing your answer...')
                    : isListening
                            ? (silenceStage === 1
                            ? '💭 Take your time, no rush...'
                            : silenceStage === 2
                                ? '⏭️ No answer detected. Moving to the next question...'
                                : interviewerStatus
                                    ? interviewerStatus
                                    : '🎤 Listening to your response...')
                        : questionCount > totalQuestions
                            ? 'Q&A — Your Turn to Ask'
                            : `Q${questionCount} of ${totalQuestions} — Take your time to think`}
        </span>
        {questionCount > 0 && (
            <span className="ci-status-progress">Q{questionCount}/{totalQuestions}</span>
        )}
    </div>

    {/* ── Proctoring Status ── */}
    <ProctoringManager
        enabled={proctoringEnabled}
        isActive={phase === 'interview'}
        emotionMetrics={emotionMetrics}
        onViolation={(v) => {
            const priorFaceWarnings = proctoringViolations.filter(vi => vi.type === 'face_not_detected').length;
            setProctoringViolations(prev => [...prev, v]);
            if (v.type === 'face_not_detected' && phase === 'interview' && !aiSpeaking && priorFaceWarnings < 3) {
                speakText("Please ensure you're looking at the camera during the interview.");
            }
        }}
        violations={proctoringViolations}
    />

    {/* ── Main Content ── */}
    <div className="ci-main-content">
        {/* Left: Interview Area */}
        <div className="ci-interview-panel">
            {/* AI Interviewer Display */}
            <div className={`ci-tile ${aiSpeaking ? 'speaking' : ''}`} style={{ flex: 1 }}>
                <div className="ci-tile-content">
                    <div className={`ci-interviewer-avatar ${loading ? 'thinking' : ''}`}>
                        <div className="ci-avatar-placeholder">
                            {companyLogo || '🤖'}
                        </div>
                        {/* Avatar state indicator */}
                        {(aiSpeaking || loading || isListening) && (
                            <div className="ci-avatar-state">
                                {aiSpeaking && <span className="ci-state-speaking">🔊 Speaking</span>}
                                {loading && !aiSpeaking && <span className="ci-state-thinking">✍️ Reviewing</span>}
                                {isListening && !aiSpeaking && !loading && <span className="ci-state-listening">👂 Listening</span>}
                            </div>
                        )}
                    </div>

                    {/* Typing indicator while AI processes */}
                    {loading && !aiSpeaking && (
                        <div className="ci-thinking-indicator">
                            <span /><span /><span />
                            <div className="ci-thinking-label">{interviewerStatus || 'Preparing next question...'}</div>
                        </div>
                    )}

                    <div className={`ci-question-card ${loading && !aiSpeaking ? 'shimmer' : ''} ${questionTransition ? 'question-transition' : ''}`}>
                        <div className="ci-question-label">Current Question</div>
                        <p className="ci-question-text">
                            {currentQuestion || 'I will ask your first interview question in a moment.'}
                        </p>
                    </div>
                </div>

                <div className="ci-tile-nameplate">
                    {aiSpeaking && <span className="ci-speaking-dot" />}
                    {interviewerName} · {companyName}
                    {aiSpeaking && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#a5b4fc' }}>Speaking</span>}
                    {loading && !aiSpeaking && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#fbbf24' }}>Reviewing...</span>}
                    {isListening && !aiSpeaking && !loading && <span style={{ marginLeft: 'auto', fontSize: 11, color: '#22c55e' }}>Listening</span>}
                </div>
            </div>

            {/* Captions Overlay — User speech */}
            {isListening && (transcript || interimText) && (
                <div className="ci-captions-overlay">
                    <div className="ci-captions-bar">
                        <div className="ci-captions-indicator">
                            <span className="ci-captions-live-dot" />
                            <span>LIVE</span>
                        </div>
                        <p className="ci-captions-text">
                            {transcript && <span className="ci-captions-final">{transcript}</span>}
                            {isTranscribing && <span className="ci-captions-interim"> [Transcribing...] </span>}
                            {!isTranscribing && interimText && <span className="ci-captions-interim">{interimText}</span>}
                            <span ref={captionsEndRef} />
                        </p>
                        {autoSendCountdown > 0 && !isTranscribing && (
                            <div className="ci-captions-autosend">
                                <svg className="ci-autosend-ring" viewBox="0 0 36 36">
                                    <circle cx="18" cy="18" r="16" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="2" />
                                    <circle cx="18" cy="18" r="16" fill="none" stroke="#818cf8" strokeWidth="2"
                                        strokeDasharray={`${(autoSendCountdown / AUTO_SUBMIT_COUNTDOWN_SECONDS) * 100.53} 100.53`}
                                        strokeLinecap="round" transform="rotate(-90 18 18)"
                                        style={{ transition: 'stroke-dasharray 0.9s linear' }}
                                    />
                                </svg>
                                <span>{autoSendCountdown}s</span>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* AI Speech Captions — shows what the AI is saying */}
            {aiSpeaking && aiSpeechCaption && (
                <div className="ci-ai-caption-overlay">
                    <div className="ci-ai-caption-bar">
                        <div className="ci-ai-caption-indicator">
                            <Volume2 size={12} />
                            <span>AI Speaking</span>
                        </div>
                        <p className="ci-ai-caption-text">{aiSpeechCaption}</p>
                    </div>
                </div>
            )}
        </div>

        {/* Right Sidebar: Profiles */}
        <div className="ci-sidebar-right">
            {/* AI Interviewer */}
            <div className="ci-profile-card">
                <div className={`ci-profile-avatar ${aiSpeaking ? 'speaking' : ''}`}>
                    <div className="ci-profile-avatar-placeholder">
                        {companyLogo || '🤖'}
                    </div>
                </div>
                {aiSpeaking && (
                    <div className="ci-speaking-wave">
                        <span /><span /><span /><span /><span />
                    </div>
                )}
                <div className="ci-profile-name">{interviewerName}</div>
                <div className="ci-profile-role">{config.stage} · {companyName}</div>
            </div>

            {/* Candidate */}
            <div className="ci-profile-card">
                <div className={`ci-profile-avatar ${isListening ? 'listening' : ''}`}>
                    {cameraOn && stream ? (
                        <video
                            ref={handleVideoRef}
                            autoPlay muted playsInline
                            style={{ width: '100%', height: '100%', objectFit: 'cover', transform: 'scaleX(-1)' }}
                        />
                    ) : (
                        <div className="ci-profile-avatar-placeholder">
                            {user?.user_metadata?.full_name?.[0] || '👤'}
                        </div>
                    )}
                </div>
                <div className="ci-profile-name">{user?.user_metadata?.full_name || 'You'}</div>
                <div className="ci-profile-role">Candidate</div>
            </div>

            {/* Emotion detector (hidden, processes in background) */}
            {emotionEnabled && cameraOn && stream && (
                <EmotionDetector
                    videoRef={videoRef}
                    enabled={emotionEnabled}
                    onMetricsUpdate={setEmotionMetrics}
                />
            )}
        </div>

        {/* Chat Sidebar (togglable) */}
        {chatOpen && (
            <div className="ci-chat-panel">
                <div className="ci-chat-header">
                    <h3><MessageSquare size={14} /> Interview Chat</h3>
                    <button className="ci-topbar-icon-btn" onClick={() => setChatOpen(false)}>
                        <X size={14} />
                    </button>
                </div>

                <div className="ci-chat-messages">
                    {conversation.map((msg, idx) => (
                        <div key={idx} className={`ci-chat-msg ${msg.role === 'interviewer' ? 'interviewer' : msg.role === 'candidate' ? 'candidate' : 'feedback'}`}>
                            {msg.role === 'interviewer' && (
                                <>
                                    <div className="ci-msg-sender">
                                        {companyLogo} {interviewerName}
                                        <span className="ci-msg-time">
                                            {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                    <p className="ci-msg-text">{msg.content}</p>
                                    {msg.tips?.length > 0 && (
                                        <div className="ci-msg-tips">
                                            {msg.tips.map((t, i) => <span key={i} className="ci-msg-tip">💡 {t}</span>)}
                                        </div>
                                    )}
                                </>
                            )}
                            {msg.role === 'candidate' && (
                                <>
                                    <div className="ci-msg-sender you">
                                        You
                                        <span className="ci-msg-time">
                                            {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                        </span>
                                    </div>
                                    <p className="ci-msg-text">{msg.content}</p>
                                </>
                            )}
                            {msg.role === 'feedback' && (
                                <>
                                    {msg.reaction && (
                                        <div className="ci-reaction-badge">
                                            {msg.reaction === 'impressed' && '🌟 Impressed'}
                                            {msg.reaction === 'encouraging' && '👏 Encouraging'}
                                            {msg.reaction === 'probing' && '🔍 Digging Deeper'}
                                            {msg.reaction === 'challenging' && '💪 Challenging'}
                                            {msg.reaction === 'neutral' && '📋 Evaluating'}
                                            {msg.reaction === 'greeting' && '👋 Welcome'}
                                        </div>
                                    )}
                                    {/* Verbal feedback only — scores deferred to summary for immersion */}
                                    <div className="ci-fb-verbal">
                                        {msg.content}
                                    </div>
                                </>
                            )}
                        </div>
                    ))}

                    {loading && (
                        <div className="ci-typing-indicator">
                            <span /><span /><span />
                        </div>
                    )}
                    <div ref={chatEndRef} />
                </div>

                {/* Chat Input */}
                {questionCount <= totalQuestions + 1 && (
                    <div className="ci-chat-input-area">
                        {thinkTimeLeft > 0 && (
                            <div className="ci-think-timer">
                                <Timer size={14} />
                                <span>Take your time — {thinkTimeLeft}s</span>
                                <div className="ci-think-bar">
                                    <div className="ci-think-fill" style={{ width: `${Math.min(100, (thinkTimeLeft / 60) * 100)}%` }} />
                                </div>
                            </div>
                        )}

                        {speechFeedback && config.format === 'voice' && (
                            <div className="ci-speech-feedback">
                                <span>🎤 {speechFeedback.wpm} WPM</span>
                                <span>📝 {speechFeedback.totalFillers} fillers</span>
                                <span>✨ {speechFeedback.clarityScore}%</span>
                                {speechFeedback.confidenceScore && <span>💪 {speechFeedback.confidenceScore}%</span>}
                            </div>
                        )}

                        {!hintData && !loading && (
                            <button className="ci-hint-btn" onClick={requestHint} disabled={hintLoading}>
                                <Lightbulb size={14} />
                                {hintLoading ? 'Getting hint...' : 'Need a hint?'}
                            </button>
                        )}

                        {hintData && (
                            <div className="ci-hint-card">
                                <div className="ci-hint-header">
                                    <Lightbulb size={14} /> <strong>Hint</strong>
                                    <button className="ci-hint-close" onClick={() => setHintData(null)}><X size={12} /></button>
                                </div>
                                <p className="ci-hint-text">{hintData.hint}</p>
                                {hintData.approach && <p className="ci-hint-approach">💡 {hintData.approach}</p>}
                                {hintData.keyTopics?.length > 0 && (
                                    <div className="ci-hint-topics">
                                        {hintData.keyTopics.map((t, i) => <span key={i} className="ci-hint-topic">{t}</span>)}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="ci-chat-input-row">
                            <button
                                className={`ci-chat-mic-btn ${isListening ? 'active' : ''}`}
                                disabled={aiSpeaking || loading}
                                onClick={() => {
                                    if (aiSpeaking || loading) return;
                                    const liveInputValue = document
                                        .querySelector('.ci-chat-input-row textarea')
                                        ?.value
                                        ?.trim() || '';
                                    const hasPendingResponse = Boolean(
                                        userInput.trim() || liveInputValue || accumulatedTranscriptRef.current.trim()
                                    );
                                    if (isListening || isListeningRef.current) {
                                        sendAnswer();
                                    } else if (hasPendingResponse) {
                                        // Submit pending dictated/typed content even after transient recognition drops.
                                        sendAnswer();
                                    } else {
                                        toggleListening();
                                    }
                                }}
                                title={aiSpeaking ? 'AI speaking...' : isListening ? 'Stop & send' : 'Start speaking'}
                            >
                                {isListening ? <MicOff size={16} /> : <Mic size={16} />}
                            </button>
                            <textarea
                                value={userInput}
                                onChange={e => {
                                    latestUserInputRef.current = e.target.value;
                                    setUserInput(e.target.value);
                                }}
                                placeholder={isListening ? '🔴 Listening...' : 'Type your answer...'}
                                rows={2}
                                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAnswer(); } }}
                            />
                            <button
                                className="ci-chat-send-btn"
                                onClick={() => sendAnswer(false)}
                                disabled={!userInput.trim() || loading}
                            >
                                <Send size={16} />
                            </button>
                        </div>
                    </div>
                )}

                {questionCount > totalQuestions + 1 && !loading && (
                    <div className="ci-chat-complete">
                        <p>🎉 Interview complete!</p>
                        <button onClick={endInterview} className="ci-chat-end-btn">
                            <BarChart3 size={14} /> View Results
                        </button>
                    </div>
                )}
            </div>
        )}
    </div>

    {/* ── Bottom Controls Bar ── */}
    <div className="ci-controls-bar">
        <div className="ci-controls-left">
            <span className="ci-controls-time">
                <Clock size={14} /> {formatTime(timerDisplaySeconds)}
            </span>
        </div>

        <div className="ci-controls-center">
            <div className="ci-controls-group">
                <button
                    className={`ci-ctrl-btn mic ${!micOn ? 'muted' : ''}`}
                    onClick={toggleMic}
                    title={micOn ? 'Mute (Ctrl+M)' : 'Unmute'}
                >
                    {micOn ? <Mic size={20} /> : <MicOff size={20} />}
                </button>

                <button
                    className={`ci-ctrl-btn camera ${!cameraOn ? 'off' : ''}`}
                    onClick={toggleCamera}
                    title={cameraOn ? 'Turn off camera' : 'Turn on camera'}
                >
                    {cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
                </button>

                <button
                    className={`ci-ctrl-btn secondary ${chatOpen ? 'active' : ''}`}
                    onClick={() => setChatOpen(c => !c)}
                    title="Toggle chat"
                >
                    <MessageSquare size={20} />
                </button>

                <button
                    className={`ci-ctrl-btn secondary ${emotionEnabled ? 'active' : ''}`}
                    onClick={() => setEmotionEnabled(e => !e)}
                    title="Body language AI"
                >
                    <Eye size={20} />
                </button>

                <button
                    className={`ci-ctrl-btn secondary ${copilotOpen ? 'active' : ''}`}
                    onClick={() => setCopilotOpen(c => !c)}
                    title="AI Copilot"
                >
                    <Brain size={20} />
                </button>

                {(config.stage === 'DSA / Coding' || config.stage === 'OA') && (
                    <button
                        className={`ci-ctrl-btn secondary ${codeEditorOpen ? 'active' : ''}`}
                        onClick={() => setCodeEditorOpen(c => !c)}
                        title="Code Editor"
                    >
                        <Code2 size={20} />
                    </button>
                )}

                <button
                    className="ci-ctrl-btn end-call"
                    onClick={endInterview}
                    disabled={loading}
                    title="End interview"
                >
                    <Phone size={20} style={{ transform: 'rotate(135deg)' }} />
                </button>
            </div>
            <div className="ci-ctrl-label-bottom">
                {!tabFocused && phase === 'interview' && (
                    <span className="ci-tab-warning">⚠️ Tab unfocused — click here to resume</span>
                )}
                {tabFocused && (
                    <span>Space = Mic · Enter = Send · Esc = End</span>
                )}
            </div>
        </div>

        <div className="ci-controls-right">
            {/* Score deferred to summary for immersion */}
            <div className="ci-controls-progress">
                Q{questionCount}/{totalQuestions}
            </div>
        </div>
    </div>

    {/* AI Copilot sidebar */}
    {copilotOpen && (
        <AICopilot
            isOpen={copilotOpen}
            onToggle={() => setCopilotOpen(c => !c)}
            currentQuestion={currentQuestion}
            partialAnswer={transcript || userInput}
            stage={config.stage}
            company={companyName}
            role={config.role}
            getAuthHeaders={getAuthHeaders}
        />
    )}

    {/* Code Editor Panel (DSA/OA stages) */}
    {codeEditorOpen && (
      <Suspense fallback={null}>
        <CodeEditorPanel
            isOpen={codeEditorOpen}
            onClose={() => setCodeEditorOpen(false)}
            code={editorCode}
            onCodeChange={setEditorCode}
            language={editorLanguage}
            onLanguageChange={setEditorLanguage}
            codeFeedback={codeFeedback}
            onSubmitCode={() => sendAnswer(false)}
            loading={loading}
        />
      </Suspense>
    )}
</div>
  );
}
