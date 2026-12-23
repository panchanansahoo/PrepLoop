import { Link } from 'react-router-dom';
import { Mic, MicOff, Video, VideoOff, MessageSquare, AlertCircle, ArrowLeft, Code2, Settings, Upload, FileText } from 'lucide-react';
import { COMPANIES, STAGES, ROLES, DIFFICULTIES } from '../../data/companyPrepMeta';
import MicLevel from '../../components/interview/MicLevel';
import { INTERVIEW_LABELS, INTERVIEW_PRESETS } from '../../pages/companyInterviewConfig';

export default function CompanyInterviewLobby({
  INTERVIEW_RUNTIME_MODES,
  activePreset,
  advancedOptions,
  applyPreset,
  cameraOn,
  companyName,
  config,
  handleVideoRef,
  interviewRuntimeMode,
  isFresherHrTechMode,
  loadLatestResumeForInterview,
  loading,
  micOn,
  realtimeStartError,
  resumeContext,
  resumeFileInputRef,
  resumeFileName,
  resumeUploadLoading,
  setConfig,
  setInterviewRuntimeMode,
  setRealtimeStartError,
  setUseRealQuestions,
  setUseResumeContext,
  startInterview,
  startMedia,
  stream,
  toggleCamera,
  toggleMic,
  totalQuestions,
  updateAdvancedOption,
  uploadResumeForInterview,
  useRealQuestions,
  useResumeContext,
  user,
}) {
  return (
    <div className="ti-lobby-page">
        <div className="ti-lobby">
            {/* Left — Preview */}
            <div className="ti-lobby-preview">
                <div className="ti-lobby-video-wrap">
                    <video
                        ref={handleVideoRef}
                        autoPlay muted playsInline
                        className="ti-lobby-video"
                        style={{ display: cameraOn && stream ? 'block' : 'none' }}
                    />
                    {(!cameraOn || !stream) && (
                        <div className="ti-lobby-no-cam">
                            <div className="ti-lobby-avatar-circle">
                                <span>{user?.user_metadata?.full_name?.[0] || '👤'}</span>
                            </div>
                            <p>Camera is off</p>
                        </div>
                    )}
                    {/* Preview controls */}
                    <div className="ti-lobby-preview-controls">
                        <button
                            className={`ti-lobby-ctrl-btn ${!micOn ? 'off' : ''}`}
                            onClick={toggleMic}
                            title={micOn ? 'Mute' : 'Unmute'}
                        >
                            {micOn ? <Mic size={18} /> : <MicOff size={18} />}
                        </button>
                        <button
                            className={`ti-lobby-ctrl-btn ${!cameraOn ? 'off' : ''}`}
                            onClick={toggleCamera}
                            title={cameraOn ? 'Turn off camera' : 'Turn on camera'}
                        >
                            {cameraOn ? <Video size={18} /> : <VideoOff size={18} />}
                        </button>
                        {stream && <MicLevel stream={stream} />}
                    </div>
                </div>
                <button className="ti-check-btn" onClick={startMedia}>
                    <Settings size={14} /> Check devices
                </button>
            </div>

            {/* Right — Config */}
            <div className="ti-lobby-config">
                <div className="ti-lobby-header">
                    <Link to="/company-prep" className="ti-lobby-back">
                        <ArrowLeft size={16} /> Back
                    </Link>
                    <h1>AI Mock Interview 🎓</h1>
                    <p>Practice for your dream company — no pressure, just growth!</p>
                </div>

                <div className="ti-lobby-form">
                    {/* Company */}
                    <div className="ti-form-section">
                        <label>{INTERVIEW_LABELS.company}</label>
                        <div className="ti-company-chips">
                            {COMPANIES.map(c => (
                                <button
                                    key={c.id}
                                    className={`ti-company-chip ${config.company === c.id ? 'active' : ''}`}
                                    onClick={() => setConfig(prev => ({ ...prev, company: c.id }))}
                                    style={config.company === c.id ? { borderColor: c.color, background: `${c.color}15`, color: c.color } : {}}
                                >
                                    <span>{c.logo}</span> {c.name}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Role, Stage, Difficulty row */}
                    <div className="ti-form-row">
                        <div className="ti-form-section">
                            <label>{INTERVIEW_LABELS.role}</label>
                            <input
                                type="text"
                                list="role-suggestions"
                                value={config.role}
                                onChange={e => setConfig(prev => ({ ...prev, role: e.target.value }))}
                                placeholder="e.g. ML Engineer, iOS Dev..."
                                className="ti-role-input"
                            />
                            <datalist id="role-suggestions">
                                {ROLES.map(r => <option key={r} value={r} />)}
                            </datalist>
                        </div>
                        <div className="ti-form-section">
                            <label>{INTERVIEW_LABELS.stage}</label>
                            <select value={config.stage} onChange={e => setConfig(prev => ({ ...prev, stage: e.target.value }))}>
                                {STAGES.map(s => <option key={s} value={s}>{s}</option>)}
                            </select>
                            {(config.stage === 'OA' || config.stage === 'DSA / Coding') && (
                                <div style={{ marginTop: 8, fontSize: 12, color: '#10b981', display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(16, 185, 129, 0.1)', padding: '6px 10px', borderRadius: 8, border: '1px solid rgba(16, 185, 129, 0.2)' }}>
                                    <Code2 size={14} /> Non-voice Exam Mode — HackerRank-style silent coding environment.
                                </div>
                            )}
                        </div>
                        <div className="ti-form-section">
                            <label>{INTERVIEW_LABELS.difficulty}</label>
                            <select value={config.difficulty} onChange={e => setConfig(prev => ({ ...prev, difficulty: e.target.value }))}>
                                {DIFFICULTIES.map(d => <option key={d} value={d}>{d}</option>)}
                            </select>
                        </div>
                    </div>

                    {/* Format & Gender */}
                    <div className="ti-form-row">
                        <div className="ti-form-section">
                            <label>{INTERVIEW_LABELS.format}</label>
                            <div className="ti-format-toggle">
                                <button
                                    className={`ti-format-btn ${config.format === 'voice' ? 'active' : ''}`}
                                    onClick={() => setConfig(prev => ({ ...prev, format: 'voice' }))}
                                >
                                    <Mic size={16} /> Voice Interview
                                </button>
                                <button
                                    className={`ti-format-btn ${config.format === 'text' ? 'active' : ''}`}
                                    onClick={() => setConfig(prev => ({ ...prev, format: 'text' }))}
                                >
                                    <MessageSquare size={16} /> Text Only
                                </button>
                            </div>
                        </div>
                        <div className="ti-form-section">
                            <label>{INTERVIEW_LABELS.interviewerVoice}</label>
                            <div className="ti-format-toggle">
                                <button
                                    className={`ti-format-btn ${config.interviewerGender === 'female' ? 'active' : ''}`}
                                    onClick={() => setConfig(prev => ({ ...prev, interviewerGender: 'female' }))}
                                >
                                    Female Voice
                                </button>
                                <button
                                    className={`ti-format-btn ${config.interviewerGender === 'male' ? 'active' : ''}`}
                                    onClick={() => setConfig(prev => ({ ...prev, interviewerGender: 'male' }))}
                                >
                                    Male Voice
                                </button>
                            </div>
                        </div>
                    </div>

                    {/* Tone / Persona */}
                    <div className="ti-form-row">
                        <div className="ti-form-section">
                            <label>{INTERVIEW_LABELS.tonePersona}</label>
                            <div className="ti-format-toggle">
                                <select
                                    value={config.interviewerPersona}
                                    onChange={e => setConfig(prev => ({ ...prev, interviewerPersona: e.target.value }))}
                                    style={{ padding: '10px', borderRadius: '8px', background: 'rgba(255,255,255,0.05)', color: '#fff', border: '1px solid rgba(255,255,255,0.1)', width: '100%', fontSize: '14px' }}
                                >
                                    <option value="auto">Auto (Context-Aware)</option>
                                    <option value="friendly">Professional & Friendly</option>
                                    <option value="encouraging">Warm & Supportive</option>
                                    <option value="analytical">Analytical & Precise</option>
                                    <option value="formal">Formal & Structured</option>
                                    <option value="challenging">Rigorous & Challenging</option>
                                    <option value="casual">Casual & Relaxed</option>
                                </select>
                            </div>
                        </div>
                    </div>

                    {/* Question Source Toggle */}
                    <div className="ti-form-section">
                        <label>{INTERVIEW_LABELS.questionSource}</label>
                        <div className="ti-realq-toggle">
                            <label className="ti-toggle-switch">
                                <input
                                    type="checkbox"
                                    checked={useRealQuestions}
                                    onChange={() => setUseRealQuestions(prev => !prev)}
                                />
                                <span className="ti-toggle-slider"></span>
                            </label>
                            <span className="ti-toggle-label">
                                {useRealQuestions ? (
                                    <><span className="ti-realq-badge">📋</span> Real {companyName} interview questions</>
                                ) : (
                                    <><span className="ti-realq-badge">🤖</span> AI-generated questions</>
                                )}
                            </span>
                        {useRealQuestions && (
                            <div className="ti-realq-note">
                                Questions sourced from actual {companyName} interview reports
                            </div>
                        )}
                        </div>
                    </div>

                    <div className="ti-form-section">
                        <label>{INTERVIEW_LABELS.resumePersonalization}</label>
                        <div className="ti-realq-toggle">
                            <label className="ti-toggle-switch">
                                <input
                                    type="checkbox"
                                    checked={useResumeContext}
                                    onChange={() => setUseResumeContext(prev => !prev)}
                                />
                                <span className="ti-toggle-slider"></span>
                            </label>
                            <span className="ti-toggle-label">
                                <span className="ti-realq-badge">📄</span> Ask questions based on my CV
                            </span>
                        </div>
                        <div className="ti-resume-actions">
                            <input
                                ref={resumeFileInputRef}
                                type="file"
                                accept=".pdf,.txt,.md,.doc,.docx"
                                style={{ display: 'none' }}
                                onChange={e => uploadResumeForInterview(e.target.files?.[0])}
                            />
                            <button
                                type="button"
                                className="ti-check-btn"
                                onClick={() => resumeFileInputRef.current?.click()}
                                disabled={resumeUploadLoading}
                            >
                                <Upload size={14} /> {resumeUploadLoading ? 'Uploading CV...' : 'Upload CV'}
                            </button>
                            <button
                                type="button"
                                className="ti-check-btn"
                                onClick={loadLatestResumeForInterview}
                                disabled={resumeUploadLoading}
                            >
                                <FileText size={14} /> {resumeUploadLoading ? 'Loading...' : 'Use latest saved CV'}
                            </button>
                            {resumeFileName && (
                                <span className="ti-resume-file"><FileText size={13} /> {resumeFileName}</span>
                            )}
                        </div>
                        <div className="ti-form-row" style={{ marginTop: 12 }}>
                            <div className="ti-form-section">
                                <label>{INTERVIEW_LABELS.resumeMode}</label>
                                <select
                                    value={advancedOptions.resumeInterviewMode}
                                    onChange={e => updateAdvancedOption('resumeInterviewMode', e.target.value)}
                                >
                                    <option value="balanced">Balanced Resume Mix</option>
                                    <option value="walkthrough">Walk Me Through Your Resume</option>
                                    <option value="project-deep-dive">Project Deep Dive</option>
                                    <option value="fresher-hr-tech">Fresher HR + Technical Flow</option>
                                </select>
                            </div>
                        </div>
                        {resumeContext && (
                            <div className="ti-resume-preview">
                                <div className="ti-resume-preview-title">{resumeContext.ats_score != null ? `ATS Score: ${resumeContext.ats_score}` : 'Resume profile ready'}</div>
                                <div className="ti-resume-preview-copy">{resumeContext.summary}</div>
                                {Array.isArray(resumeContext.coreSkills) && resumeContext.coreSkills.length > 0 && (
                                    <div className="ti-resume-skill-list">
                                        {resumeContext.coreSkills.slice(0, 6).map(skill => (
                                            <span key={skill} className="ti-resume-skill-chip">{skill}</span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                        {useResumeContext && !resumeContext && (
                            <div className="ti-realq-note">
                                Upload your CV so the interviewer can ask about your actual projects, tools, and experience.
                            </div>
                        )}
                    </div>

                    {/* Advanced AI Controls */}
                    <div className="ti-form-section">
                        <label>{INTERVIEW_LABELS.advancedControls}</label>
                        <div className="ti-preset-grid">
                            {INTERVIEW_PRESETS.map(preset => (
                                <button
                                    key={preset.id}
                                    type="button"
                                    className={`ti-preset-card ${activePreset === preset.id ? 'active' : ''}`}
                                    onClick={() => applyPreset(preset)}
                                >
                                    <span className="ti-preset-title">{preset.label}</span>
                                    <span className="ti-preset-blurb">{preset.blurb}</span>
                                </button>
                            ))}
                        </div>
                        <div className="ti-preset-status">
                            {activePreset
                                ? `Preset active: ${INTERVIEW_PRESETS.find(p => p.id === activePreset)?.label || 'Custom'}`
                                : 'Preset status: Custom configuration'}
                        </div>
                        <div className="ti-realq-toggle" style={{ marginTop: 10 }}>
                            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <input
                                    type="checkbox"
                                    checked={Boolean(advancedOptions.realInterviewerMode)}
                                    onChange={e => updateAdvancedOption('realInterviewerMode', e.target.checked)}
                                />
                                <span>
                                    {INTERVIEW_LABELS.realInterviewerMode}
                                    <small style={{ display: 'block', opacity: 0.75 }}>
                                        Less coaching, sharper follow-ups, and closer to real interview pressure.
                                    </small>
                                </span>
                            </label>
                        </div>
                        <div className="ti-form-row">
                            <div className="ti-form-section">
                                <label>{INTERVIEW_LABELS.runtimeMode}</label>
                                <select
                                    value={interviewRuntimeMode}
                                    onChange={e => {
                                        setInterviewRuntimeMode(e.target.value);
                                        if (realtimeStartError) {
                                            setRealtimeStartError('');
                                        }
                                    }}
                                >
                                    {INTERVIEW_RUNTIME_MODES.map(mode => (
                                        <option key={mode.value} value={mode.value}>{mode.label}</option>
                                    ))}
                                </select>
                            </div>
                        </div>

                        {realtimeStartError && (
                            <div
                                role="alert"
                                style={{
                                    marginTop: 12,
                                    padding: '10px 12px',
                                    borderRadius: 10,
                                    border: '1px solid rgba(248, 113, 113, 0.55)',
                                    background: 'rgba(127, 29, 29, 0.25)',
                                    color: '#fecaca',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    fontSize: 13,
                                    fontWeight: 600,
                                }}
                            >
                                <AlertCircle size={16} />
                                <span>{realtimeStartError}</span>
                            </div>
                        )}

                        <div className="ti-form-row">
                            <div className="ti-form-section">
                                <label>{INTERVIEW_LABELS.interviewerStyle}</label>
                                <select
                                    value={advancedOptions.interviewerIntensity}
                                    onChange={e => updateAdvancedOption('interviewerIntensity', e.target.value)}
                                >
                                    <option value="supportive">Supportive</option>
                                    <option value="balanced">Balanced</option>
                                    <option value="challenging">Challenging</option>
                                </select>
                            </div>
                            <div className="ti-form-section">
                                <label>{INTERVIEW_LABELS.followUpDepth}</label>
                                <select
                                    value={advancedOptions.followUpDepth}
                                    onChange={e => updateAdvancedOption('followUpDepth', e.target.value)}
                                >
                                    <option value="standard">Standard</option>
                                    <option value="deep">Deep</option>
                                </select>
                            </div>
                            <div className="ti-form-section">
                                <label>{INTERVIEW_LABELS.pacing}</label>
                                <select
                                    value={advancedOptions.answerPace}
                                    onChange={e => updateAdvancedOption('answerPace', e.target.value)}
                                >
                                    <option value="slow">Slow</option>
                                    <option value="balanced">Balanced</option>
                                    <option value="fast">Fast</option>
                                </select>
                            </div>
                        </div>
                        <div className="ti-form-row">
                            <div className="ti-form-section">
                                <label>{INTERVIEW_LABELS.questions}</label>
                                <select
                                    value={advancedOptions.questionCount}
                                    onChange={e => updateAdvancedOption('questionCount', Number(e.target.value))}
                                >
                                    <option value={6}>6 Questions</option>
                                    <option value={8}>8 Questions</option>
                                    <option value={10}>10 Questions</option>
                                    <option value={12}>12 Questions</option>
                                </select>
                            </div>
                            <div className="ti-form-section" style={{ gridColumn: 'span 2' }}>
                                <label>{INTERVIEW_LABELS.focusTopics}</label>
                                <input
                                    type="text"
                                    className="ti-role-input"
                                    placeholder="e.g. caching, SQL tuning, API design"
                                    value={advancedOptions.focusTopics}
                                    onChange={e => updateAdvancedOption('focusTopics', e.target.value)}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Setup Summary Card */}
                    <div className="ti-setup-summary">
                        <div className="ti-setup-row">
                            <span className="ti-setup-icon">💼</span> <span>Role:</span> <strong>{config.role}</strong>
                        </div>
                        <div className="ti-setup-row">
                            <span className="ti-setup-icon">⏱️</span> <span>Duration:</span> <strong>{isFresherHrTechMode ? '20 mins' : '30 mins'}</strong>
                            <span className={`ti-diff-chip ${config.difficulty}`}>
                                {config.difficulty}
                            </span>
                        </div>
                        <div className="ti-setup-row">
                            <span className="ti-setup-icon">❓</span> <span>Questions:</span> <strong>{totalQuestions}</strong>
                        </div>
                    </div>
                </div>

                {/* Join button */}
                <button className="ti-join-btn" onClick={startInterview} disabled={loading}>
                    <Video size={20} />
                    {loading ? 'Connecting...' : 'Start Practice Session 🚀'}
                </button>

                <div className="ti-device-status">
                    <span className={`ti-device-chip ${micOn ? 'ok' : 'off'}`}>
                        <span className="ti-device-chip-dot"></span> Mic {micOn ? 'Ready' : 'Off'}
                    </span>
                    <span className={`ti-device-chip ${cameraOn && stream ? 'ok' : 'off'}`}>
                        <span className="ti-device-chip-dot"></span> Cam {cameraOn && stream ? 'Ready' : 'Off'}
                    </span>
                </div>

                <div className="ti-lobby-footnote">
                    <span>🔒 Your camera feed stays local — nothing is recorded or sent</span>
                    <br />
                    <span style={{ fontSize: '12px', opacity: 0.7, marginTop: '4px', display: 'inline-block' }}>💪 This is a safe space to practice — mistakes are part of learning!</span>
                </div>
            </div>
        </div>
    </div>
  );
}
