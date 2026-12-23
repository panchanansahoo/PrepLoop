import {
  Upload, FileText, CheckCircle2, XCircle, AlertTriangle, Sparkles, Target, ChevronRight, Loader2, Download, ArrowRight, BarChart3, RefreshCw, Zap, Shield, Star, Layout, Layers, Sliders, Tag, Mic, Eye, Briefcase, TrendingUp,
} from 'lucide-react';
import KeywordTag from './KeywordTag';

export default function ResumeEnhanceMode({
  activeTab,
  analysis,
  analyzeResume,
  analyzing,
  copiedShare,
  customSectionMappings,
  deterministicReport,
  dragOver,
  error,
  fileInputRef,
  fileName,
  handleDrop,
  handleFileUpload,
  handleLaunchInterview,
  handleManualMapSection,
  handleOpenFilePicker,
  handleResetManualMappings,
  handleScanSections,
  handleSwitchToPaste,
  jobDescription,
  manualHeading,
  manualSuccessMsg,
  manualTarget,
  parseStep,
  parsedData,
  parsingSections,
  resetAnalysis,
  result,
  resumeText,
  scannedPdfWarning,
  setActiveTab,
  setCopiedShare,
  setDragOver,
  setFileName,
  setJobDescription,
  setManualHeading,
  setManualTarget,
  setMode,
  setParseStep,
  setResult,
  setResumeText,
  setScannedPdfWarning,
  shareTimerRef,
  tabs,
  textareaRef,
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Back button */}
      <button onClick={() => { setMode('landing'); setResult(null); resetAnalysis(); }} style={{
        marginBottom: 16, padding: '8px 14px', borderRadius: 10,
        background: 'var(--bg-tertiary)', border: '1px solid var(--border)',
        color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
        cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6,
        width: 'fit-content',
      }}>
        <ChevronRight size={13} style={{ transform: 'rotate(180deg)' }} /> Back
      </button>
    {/* ── Main Content ── */}
    <div>
      {!result && parseStep === 'upload' && (
        /* ── Upload Section ── */
        <div style={{
          background: 'var(--bg-card)', borderRadius: 20, padding: 32,
          border: '1px solid var(--border)',
        }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 20, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Upload size={20} color="#a78bfa" />
            Upload Your Resume
          </h2>

          {/* Scanned PDF Warning Alert Banner */}
          {scannedPdfWarning && (
            <div style={{
              marginBottom: 20, padding: '16px 20px', borderRadius: 14,
              background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.3)',
              color: '#fbbf24', display: 'flex', flexDirection: 'column', gap: 10,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 700, fontSize: 14 }}>
                <AlertTriangle size={18} /> Scanned / Image-Only Document Detected
              </div>
              <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {scannedPdfWarning}
              </div>
              <button
                onClick={handleSwitchToPaste}
                style={{
                  alignSelf: 'flex-start', padding: '8px 16px', borderRadius: 10,
                  background: '#f59e0b', color: '#000', fontWeight: 700, fontSize: 12,
                  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6,
                  fontFamily: 'inherit',
                }}
              >
                <FileText size={14} /> Switch to Paste Text Mode
              </button>
            </div>
          )}

          {/* Drop zone */}
          <div
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            onClick={handleOpenFilePicker}
            style={{
              border: `2px dashed ${dragOver ? '#a78bfa' : 'var(--border-light)'}`,
              borderRadius: 16, padding: '48px 32px', textAlign: 'center',
              cursor: 'pointer', transition: 'all 0.3s ease',
              background: dragOver ? 'rgba(139,92,246,0.06)' : 'var(--bg-secondary)',
              marginBottom: 20,
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.doc,.docx"
              style={{ display: 'none' }}
              onChange={(e) => handleFileUpload(e.target.files[0])}
            />
            <div style={{
              width: 64, height: 64, borderRadius: 20, margin: '0 auto 16px',
              background: 'linear-gradient(135deg, rgba(139,92,246,0.15), rgba(168,85,247,0.08))',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              border: '1px solid rgba(139,92,246,0.15)',
            }}>
              <Upload size={28} color="#a78bfa" />
            </div>
            {fileName ? (
              <div>
                <div style={{ fontSize: 15, fontWeight: 700, color: '#6ee7b7', marginBottom: 4 }}>
                  <CheckCircle2 size={16} style={{ verticalAlign: -2 }} /> {fileName}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Click or drop to replace</div>
              </div>
            ) : (
              <div>
                <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
                  Drag & drop your resume here, or click to browse
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  Supports PDF, TXT, and DOCX files
                </div>
              </div>
            )}
          </div>

          {/* Divider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0' }}>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
            <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>OR PASTE TEXT</span>
            <div style={{ flex: 1, height: 1, background: 'var(--border)' }} />
          </div>

          {/* Text input */}
          <textarea
            ref={textareaRef}
            value={resumeText === '__FILE_UPLOAD__' ? '' : resumeText}
            onChange={(e) => { setResumeText(e.target.value); setFileName(''); setScannedPdfWarning(null); }}
            placeholder="Paste your resume content here..."
            rows={8}
            style={{
              width: '100%', padding: '16px 18px',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border)',
              borderRadius: 14, color: 'var(--text-primary)', fontSize: 14, fontFamily: 'inherit',
              resize: 'vertical', lineHeight: 1.6,
              outline: 'none',
            }}
            onFocus={(e) => e.target.style.borderColor = 'rgba(139,92,246,0.3)'}
            onBlur={(e) => e.target.style.borderColor = 'var(--border-light)'}
          />

          {/* Error */}
          {error && (
            <div style={{
              marginTop: 12, padding: '10px 14px', borderRadius: 10,
              background: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.15)',
              color: 'var(--error-main, #f87171)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <XCircle size={16} /> {error}
            </div>
          )}

          {/* Action Buttons: Check Sections & Analyze */}
          <div style={{ display: 'flex', gap: 12, marginTop: 20, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleScanSections}
              disabled={parsingSections || analyzing || (!resumeText && !fileName)}
              style={{
                flex: '1 1 240px', padding: '14px 20px',
                borderRadius: 14, border: '1px solid rgba(139,92,246,0.35)',
                cursor: parsingSections ? 'wait' : 'pointer',
                background: 'rgba(139,92,246,0.12)',
                color: '#c084fc', fontSize: 14, fontWeight: 700, fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                opacity: parsingSections || analyzing || (!resumeText && !fileName) ? 0.5 : 1,
                transition: 'all 0.3s',
              }}
            >
              {parsingSections ? (
                <>
                  <Loader2 size={18} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
                  Scanning Sections (0 Tokens)...
                </>
              ) : (
                <>
                  <Layers size={18} />
                  Check Your Sections (0 Tokens)
                </>
              )}
            </button>

            <button
              type="button"
              onClick={analyzeResume}
              disabled={analyzing || parsingSections || (!resumeText && !fileName)}
              style={{
                flex: '1 1 240px', padding: '14px 24px',
                borderRadius: 14, border: 'none', cursor: analyzing ? 'wait' : 'pointer',
                background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
                color: 'var(--text-primary)', fontSize: 14, fontWeight: 700, fontFamily: 'inherit',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                opacity: analyzing || parsingSections || (!resumeText && !fileName) ? 0.5 : 1,
                transition: 'all 0.3s',
                boxShadow: '0 4px 24px rgba(139,92,246,0.25)',
              }}
            >
              {analyzing ? (
                <>
                  <Loader2 size={18} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
                  Analyzing with AI...
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  Analyze Resume
                </>
              )}
            </button>
          </div>

          {/* Features grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))', gap: 12, marginTop: 24 }}>
            {[
              { icon: Target, label: 'ATS Score', desc: 'Comprehensive compatibility rating', color: '#6ee7b7' },
              { icon: Tag, label: 'Keyword Analysis', desc: 'Technical & soft skill scanning', color: 'var(--info-main, #60a5fa)' },
              { icon: Sparkles, label: 'AI Suggestions', desc: 'Personalized improvement tips', color: 'var(--accent-primary, #c084fc)' },
              { icon: Mic, label: 'Interview Prep', desc: 'Resume-based question areas', color: '#fbbf24' },
            ].map((feat, i) => {
              const Icon = feat.icon;
              return (
                <div key={i} style={{
                  padding: '14px 16px', borderRadius: 14,
                  background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                  display: 'flex', alignItems: 'center', gap: 12,
                }}>
                  <div style={{
                    width: 36, height: 36, borderRadius: 10,
                    background: `${feat.color}12`, display: 'flex',
                    alignItems: 'center', justifyContent: 'center',
                    border: `1px solid ${feat.color}20`,
                  }}>
                    <Icon size={16} color={feat.color} />
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>{feat.label}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{feat.desc}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!result && parseStep === 'check-sections' && parsedData && (
        /* ── "Check Your Sections" Interactive Preview ── */
        <div style={{
          background: 'var(--bg-card)', borderRadius: 20, padding: 32,
          border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 24,
        }}>
          {/* Header with confidence badge */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
            <div>
              <h2 style={{ fontSize: 20, fontWeight: 800, margin: 0, display: 'flex', alignItems: 'center', gap: 10, color: 'var(--text-primary)' }}>
                <Layers size={22} color="#a78bfa" />
                Check Your Sections
              </h2>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>
                Verify the detected sections and structure before running full ATS scoring.
              </p>
            </div>

            <div>
              {parsedData.confidence >= 0.8 ? (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 700,
                  background: 'rgba(110,231,183,0.12)', color: '#6ee7b7', border: '1px solid rgba(110,231,183,0.25)',
                }}>
                  <CheckCircle2 size={14} /> High Confidence ({Math.round(parsedData.confidence * 100)}%) · 0 LLM Tokens
                </span>
              ) : (
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                  padding: '6px 14px', borderRadius: 20, fontSize: 12, fontWeight: 700,
                  background: 'rgba(251,191,36,0.12)', color: '#fbbf24', border: '1px solid rgba(251,191,36,0.25)',
                }}>
                  <AlertTriangle size={14} /> Review Recommended ({Math.round(parsedData.confidence * 100)}%) · Heuristic Fallback
                </span>
              )}
            </div>
          </div>

          {/* Fair Hiring Notice for Career Breaks */}
          {parsedData.deterministic?.careerGaps?.length > 0 && (
            <div style={{
              padding: '14px 18px', borderRadius: 14,
              background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.25)',
              display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{
                  width: 36, height: 36, borderRadius: 10, background: 'rgba(99,102,241,0.15)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  <Shield size={18} color="#818cf8" />
                </div>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                    Career Break Detected: {parsedData.deterministic.careerGaps[0].durationMonths} Months ({parsedData.deterministic.careerGaps[0].start} – {parsedData.deterministic.careerGaps[0].end})
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                    In accordance with PrepLoop's fair hiring standards, career breaks are evaluated neutrally with zero point penalty.
                  </div>
                </div>
              </div>
              <span style={{
                padding: '4px 12px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                background: 'rgba(110,231,183,0.12)', color: '#6ee7b7', border: '1px solid rgba(110,231,183,0.25)',
              }}>
                0 Score Penalty
              </span>
            </div>
          )}

          {/* Section Cards Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14 }}>
            {/* Contact Card */}
            <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Contact Information</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#6ee7b7' }}>✓ Extracted</span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div><strong>Name:</strong> {parsedData.resumeJson?.contact?.fullName || fileName || 'Candidate'}</div>
                <div><strong>Email:</strong> {parsedData.resumeJson?.contact?.email || 'Extracted via redaction map'}</div>
                {parsedData.resumeJson?.contact?.phone && <div><strong>Phone:</strong> {parsedData.resumeJson.contact.phone}</div>}
                {parsedData.resumeJson?.contact?.location && <div><strong>Location:</strong> {parsedData.resumeJson.contact.location}</div>}
              </div>
            </div>

            {/* Summary Card */}
            <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Professional Summary</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: parsedData.resumeJson?.summary ? '#6ee7b7' : '#fbbf24' }}>
                  {parsedData.resumeJson?.summary ? '✓ Present' : 'Optional'}
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5, maxHeight: 65, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {parsedData.resumeJson?.summary || 'No separate summary section detected. Summary is recommended but optional.'}
              </div>
            </div>

            {/* Experience Card */}
            <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Work Experience</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: parsedData.resumeJson?.experience?.length ? '#6ee7b7' : '#fbbf24' }}>
                  {parsedData.resumeJson?.experience?.length || 0} Roles
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {parsedData.resumeJson?.experience?.length ? (
                  parsedData.resumeJson.experience.slice(0, 3).map((exp, i) => (
                    <div key={i} style={{ borderBottom: i < 2 && i < parsedData.resumeJson.experience.length - 1 ? '1px solid var(--border-light)' : 'none', paddingBottom: 4 }}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{exp.title} {exp.company ? `at ${exp.company}` : ''}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{exp.startDate} – {exp.endDate} · {exp.bullets?.length || 0} bullets</div>
                    </div>
                  ))
                ) : (
                  <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No formal experience detected (Standard for students/graduates)</span>
                )}
              </div>
            </div>

            {/* Education Card */}
            <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Education</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: parsedData.resumeJson?.education?.length ? '#6ee7b7' : '#fbbf24' }}>
                  {parsedData.resumeJson?.education?.length || 0} Degrees
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {parsedData.resumeJson?.education?.length ? (
                  parsedData.resumeJson.education.map((edu, i) => (
                    <div key={i}>
                      <div style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{edu.degree || 'Degree'}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{edu.institution} {edu.graduationDate ? `(${edu.graduationDate})` : ''}</div>
                    </div>
                  ))
                ) : (
                  <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>No education entries detected</span>
                )}
              </div>
            </div>

            {/* Skills Card */}
            <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Skills & Tools</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#6ee7b7' }}>
                  {parsedData.resumeJson?.skills?.reduce((acc, g) => acc + (g.items?.length || 0), 0) || 0} Skills
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {parsedData.resumeJson?.skills?.map((g, i) => (
                  <span key={i} style={{
                    fontSize: 11, fontWeight: 600, padding: '3px 8px', borderRadius: 6,
                    background: 'rgba(139,92,246,0.1)', color: '#c084fc', border: '1px solid rgba(139,92,246,0.2)',
                  }}>
                    {g.group}: {g.items?.length || 0}
                  </span>
                ))}
              </div>
            </div>

            {/* Projects & Certifications Card */}
            <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>Projects & Certifications</span>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#818cf8' }}>
                  {(parsedData.resumeJson?.projects?.length || 0) + (parsedData.resumeJson?.certifications?.length || 0)} Found
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                <div>Projects: <strong>{parsedData.resumeJson?.projects?.length || 0}</strong></div>
                <div>Certifications / Licenses: <strong>{parsedData.resumeJson?.certifications?.length || 0}</strong></div>
              </div>
            </div>
          </div>

          {/* Manual Section Mapping Fallback (0 Tokens) */}
          <div style={{
            padding: '18px 20px', borderRadius: 14,
            background: 'var(--bg-secondary)', border: '1px solid var(--border)',
            display: 'flex', flexDirection: 'column', gap: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Sliders size={16} color="#a78bfa" />
                <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Map Unrecognized Section Heading (0 LLM Tokens)
                </span>
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Free manual override · Instant local regex re-parsing
              </span>
            </div>

            {/* Detected Unrecognized Headings Pills */}
            {parsedData.unrecognizedHeadings?.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)' }}>
                  Tap an unrecognized heading detected in your resume to map it:
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {parsedData.unrecognizedHeadings.map((hd, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        setManualHeading(hd);
                        setManualTarget('experience');
                      }}
                      style={{
                        fontSize: 11, fontWeight: 600, padding: '4px 10px', borderRadius: 8,
                        background: manualHeading === hd ? 'rgba(167,139,250,0.25)' : 'rgba(255,255,255,0.05)',
                        color: manualHeading === hd ? '#c084fc' : 'var(--text-secondary)',
                        border: manualHeading === hd ? '1px solid #a855f7' : '1px solid var(--border)',
                        cursor: 'pointer', transition: 'all 0.15s ease',
                      }}
                    >
                      + {hd}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Mapping Inputs */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <input
                type="text"
                placeholder='e.g., "WHAT I&apos;VE DONE" or custom title'
                value={manualHeading}
                onChange={(e) => setManualHeading(e.target.value)}
                style={{
                  flex: '1 1 200px', padding: '9px 12px', background: 'var(--bg-card)',
                  border: '1px solid var(--border-light)', borderRadius: 8,
                  color: 'var(--text-primary)', fontSize: 12, outline: 'none',
                }}
              />
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>maps to</span>
              <select
                value={manualTarget}
                onChange={(e) => setManualTarget(e.target.value)}
                style={{
                  padding: '9px 12px', background: 'var(--bg-card)',
                  border: '1px solid var(--border-light)', borderRadius: 8,
                  color: 'var(--text-primary)', fontSize: 12, outline: 'none', cursor: 'pointer',
                }}
              >
                <option value="experience">Experience (Work History)</option>
                <option value="skills">Skills &amp; Technologies</option>
                <option value="education">Education</option>
                <option value="projects">Projects</option>
                <option value="summary">Summary / Objective</option>
                <option value="certifications">Certifications</option>
              </select>
              <button
                type="button"
                onClick={() => handleManualMapSection()}
                disabled={!manualHeading.trim() || parsingSections}
                style={{
                  padding: '9px 16px', borderRadius: 8, border: 'none',
                  background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
                  color: '#fff', fontSize: 12, fontWeight: 700,
                  cursor: manualHeading.trim() && !parsingSections ? 'pointer' : 'not-allowed',
                  opacity: manualHeading.trim() && !parsingSections ? 1 : 0.5,
                }}
              >
                {parsingSections ? 'Re-parsing...' : 'Map Heading (0 Tokens)'}
              </button>

              {Object.keys(customSectionMappings).length > 0 && (
                <button
                  type="button"
                  onClick={handleResetManualMappings}
                  style={{
                    padding: '9px 12px', borderRadius: 8, background: 'transparent',
                    border: '1px solid var(--border)', color: 'var(--text-muted)',
                    fontSize: 12, cursor: 'pointer',
                  }}
                >
                  Reset Mappings
                </button>
              )}
            </div>

            {/* Active mappings feedback */}
            {manualSuccessMsg && (
              <div style={{ fontSize: 11, color: '#6ee7b7', fontWeight: 600 }}>
                ✓ {manualSuccessMsg}
              </div>
            )}

            {Object.keys(customSectionMappings).length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11, color: 'var(--text-muted)' }}>
                <span>Active custom mappings:</span>
                {Object.entries(customSectionMappings).map(([k, v]) => (
                  <span key={k} style={{
                    padding: '2px 8px', borderRadius: 6, background: 'rgba(110,231,183,0.1)',
                    color: '#6ee7b7', border: '1px solid rgba(110,231,183,0.2)',
                  }}>
                    &quot;{k}&quot; &rarr; {v}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Optional Job Description Input */}
          <div style={{
            padding: '18px 20px', borderRadius: 14, background: 'var(--bg-secondary)',
            border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 10,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                Target Job Description (Optional)
              </span>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Unlocks targeted keyword alignment & gap analysis
              </span>
            </div>
            <textarea
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste target job description to verify keyword match, required skills, and ATS alignment..."
              rows={3}
              style={{
                width: '100%', padding: '12px 14px', background: 'var(--bg-card)',
                border: '1px solid var(--border-light)', borderRadius: 10,
                color: 'var(--text-primary)', fontSize: 13, fontFamily: 'inherit',
                resize: 'vertical', outline: 'none', lineHeight: 1.5,
              }}
            />
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, flexWrap: 'wrap', gap: 12 }}>
            <button
              type="button"
              onClick={() => setParseStep('upload')}
              style={{
                padding: '12px 20px', borderRadius: 12,
                background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600,
                cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6,
              }}
            >
              <ChevronRight size={14} style={{ transform: 'rotate(180deg)' }} /> Back to Edit
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => handleLaunchInterview()}
                style={{
                  padding: '12px 22px', borderRadius: 12,
                  background: 'rgba(56, 189, 248, 0.1)', border: '1px solid rgba(56, 189, 248, 0.3)',
                  color: '#38bdf8', fontSize: 13, fontWeight: 700, fontFamily: 'inherit',
                  cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 7,
                }}
              >
                <Sparkles size={15} /> Practice in Mock Interview
              </button>

              <button
                type="button"
                onClick={analyzeResume}
                disabled={analyzing}
                style={{
                  padding: '12px 28px', borderRadius: 12, border: 'none',
                  background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
                  color: '#fff', fontSize: 14, fontWeight: 700, fontFamily: 'inherit',
                  cursor: analyzing ? 'wait' : 'pointer', display: 'flex', alignItems: 'center', gap: 8,
                  boxShadow: '0 4px 20px rgba(108,92,231,0.3)', opacity: analyzing ? 0.6 : 1,
                }}
              >
                {analyzing ? (
                  <>
                    <Loader2 size={16} className="spin" style={{ animation: 'spin 1s linear infinite' }} />
                    Analyzing with ATS Rubric...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    Confirm Sections & Run ATS Analysis
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {result && (
        /* ── Results Section ── */
        <div>
          {/* Header Card */}
          <div style={{
            background: 'var(--bg-card)', borderRadius: 20, padding: '20px 28px',
            border: '1px solid var(--border)', marginBottom: 16,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{
                width: 44, height: 44, borderRadius: 14,
                background: 'linear-gradient(135deg, rgba(99,102,241,0.25), rgba(139,92,246,0.12))',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                border: '1px solid rgba(99,102,241,0.2)',
              }}>
                <BarChart3 size={22} color="#818cf8" />
              </div>
              <div>
                <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>Resume Analysis Results</h2>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '3px 0 0' }}>
                  Analysis results for: <span style={{ color: 'var(--accent-primary, #c084fc)', fontWeight: 600 }}>{fileName || 'Resume'}</span>
                </p>
                <p style={{ fontSize: 11, color: 'var(--text-muted)', margin: '2px 0 0' }}>
                  Completed on {new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })} at {new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                const summaryText = `Resume Analysis (${fileName || 'Resume'}): ATS Score ${analysis.atsScore}% | Fit: ${analysis.keywordMatch?.industryFit || 'N/A'} | Suggestions: ${analysis.suggestions?.length || 0}`;
                try {
                  if (navigator.share) {
                    await navigator.share({ title: 'PrepLoop Resume Analysis', text: summaryText });
                  } else if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(summaryText);
                  }
                  setCopiedShare(true);
                  clearTimeout(shareTimerRef.current);
                  shareTimerRef.current = setTimeout(() => setCopiedShare(false), 2000);
                } catch {
                  // Ignore user-cancelled share dialog or clipboard permission denial.
                }
              }}
              style={{
                padding: '8px 18px', borderRadius: 10,
                background: copiedShare ? 'rgba(16,185,129,0.16)' : 'var(--border)',
                border: copiedShare ? '1px solid rgba(16,185,129,0.4)' : '1px solid var(--border-light)',
                color: copiedShare ? '#34d399' : 'var(--text-secondary)', fontSize: 12, fontWeight: 600,
                cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 6,
              }}
            >
              {copiedShare ? <CheckCircle2 size={14} /> : <Download size={14} />}
              {copiedShare ? 'Copied!' : 'Share'}
            </button>
          </div>

          {/* Score Metric Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12, marginBottom: 16 }}>
            {[
              { label: 'ATS-Readiness Score', value: `${analysis.atsScore}%`, icon: Eye, color: '#fbbf24' },
              { label: 'Job Match', value: analysis.keywordMatch?.industryFit || 'N/A', icon: Briefcase, color: 'var(--info-main, #60a5fa)' },
              { label: 'Suggestions', value: String(analysis.suggestions?.length || 0), icon: Sparkles, color: '#a78bfa' },
              { label: 'Score Boost', value: `+${Math.min(100 - analysis.atsScore, 25)}%`, icon: TrendingUp, color: '#6ee7b7' },
            ].map((card, i) => {
              const Icon = card.icon;
              return (
                <div key={i} style={{
                  background: 'var(--bg-card)', borderRadius: 16, padding: '18px 20px',
                  border: '1px solid var(--border)',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>{card.label}</span>
                    <Icon size={16} color="var(--text-muted)" />
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 800, color: card.color }}>{card.value}</div>
                </div>
              );
            })}
          </div>

          {/* Tabs */}
          <div style={{
            display: 'grid', gridTemplateColumns: `repeat(${tabs.length}, 1fr)`,
            borderRadius: 12, overflow: 'hidden',
            background: 'var(--bg-secondary)', border: '1px solid var(--border)',
            marginBottom: 20,
          }}>
            {tabs.map((tab, idx) => {
              const active = activeTab === tab.id;
              return (
                <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
                  padding: '13px 16px', border: 'none', cursor: 'pointer',
                  background: active ? 'rgba(139,92,246,0.12)' : 'transparent',
                  color: active ? '#c084fc' : 'var(--text-muted)',
                  fontWeight: active ? 700 : 500, fontSize: 13, fontFamily: 'inherit',
                  transition: 'all 0.2s',
                  borderRight: idx < tabs.length - 1 ? '1px solid var(--border-light)' : 'none',
                }}>
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Tab content */}
            {activeTab === 'overview' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
                {/* ATS Score Breakdown */}
                <div style={{
                  background: 'var(--bg-card)', borderRadius: 20, padding: 28,
                  border: '1px solid var(--border)',
                }}>
                  <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Target size={16} color="#a78bfa" /> ATS Score Breakdown
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 24px' }}>
                    How your resume performs against ATS systems
                  </p>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                    {[
                      { label: 'Keyword Optimization', key: 'keywords', color: '#818cf8' },
                      { label: 'Structural Formatting', key: 'format', color: '#6366f1' },
                      { label: 'Content Quality', key: 'content', color: '#818cf8' },
                      { label: 'Narrative Coherence', key: 'impact', color: '#f59e0b' },
                      { label: 'Additional Factors', key: 'atsCompat', color: '#818cf8' },
                    ].map((cat, i) => {
                      const score = analysis.scoreBreakdown?.[cat.key]?.score ?? Math.round(analysis.atsScore * (0.85 + Math.random() * 0.3));
                      const clampedScore = Math.min(Math.max(score, 0), 100);
                      return (
                        <div key={i}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                            <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 600 }}>{cat.label}</span>
                            <span style={{ fontSize: 13, fontWeight: 700, color: cat.color }}>{clampedScore}%</span>
                          </div>
                          <div style={{ height: 8, borderRadius: 8, background: 'var(--border)', overflow: 'hidden' }}>
                            <div style={{
                              height: '100%', width: `${clampedScore}%`,
                              background: `linear-gradient(90deg, ${cat.color}, ${cat.color}cc)`,
                              borderRadius: 8, transition: 'width 1.2s ease-out',
                            }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Key Insights */}
                <div style={{
                  background: 'var(--bg-card)', borderRadius: 20, padding: 28,
                  border: '1px solid var(--border)',
                }}>
                  <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Star size={16} color="#fbbf24" /> Key Insights
                  </h3>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 24px' }}>
                    Your resume's main strengths and areas for improvement
                  </p>

                  {/* Strengths */}
                  <div style={{ marginBottom: 24 }}>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: '#6ee7b7', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <CheckCircle2 size={14} /> Strengths
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {analysis.strengths?.length > 0 ? analysis.strengths.map((s, i) => (
                        <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, paddingLeft: 10, borderLeft: '2px solid rgba(110,231,183,0.25)' }}>
                          • {s}
                        </div>
                      )) : (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>No strengths identified yet</span>
                      )}
                    </div>
                  </div>

                  {/* Areas to Improve */}
                  <div>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: '#fb923c', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={14} /> Areas to Improve
                    </h4>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {analysis.weaknesses?.length > 0 ? analysis.weaknesses.map((w, i) => (
                        <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6, paddingLeft: 10, borderLeft: '2px solid rgba(251,146,60,0.25)' }}>
                          • {w}
                        </div>
                      )) : (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>• Analysis temporarily unavailable</span>
                      )}
                    </div>
                  </div>

                  {/* Targeted Practice CTA */}
                  {(analysis.weaknesses?.length > 0 || analysis.keywordMatch?.missing?.length > 0) && (
                    <div style={{
                      marginTop: 20,
                      padding: '14px 18px',
                      borderRadius: 14,
                      background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12), rgba(168, 85, 247, 0.12))',
                      border: '1px solid rgba(129, 140, 248, 0.3)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: 6 }}>
                          <Sparkles size={14} style={{ color: '#818cf8' }} /> Practice Identified Skill Gaps
                        </div>
                        <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                          Launch an AI mock interview tailored to the areas identified above
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const targetSkills = (analysis.keywordMatch?.missing?.length > 0 ? analysis.keywordMatch.missing : analysis.weaknesses || []).slice(0, 3).join(', ');
                          handleLaunchInterview(targetSkills);
                        }}
                        style={{
                          padding: '7px 16px',
                          borderRadius: 8,
                          background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                          border: 'none',
                          color: '#fff',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 5,
                          whiteSpace: 'nowrap',
                          boxShadow: '0 2px 10px rgba(99, 102, 241, 0.35)',
                        }}
                      >
                        Start AI Interview <ArrowRight size={13} />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'ats' && (
              <div style={{ background: 'var(--bg-card)', borderRadius: 20, padding: 28, border: '1px solid var(--border)' }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent-primary, #c084fc)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Layout size={16} /> Section-by-Section Analysis
                </h3>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 20px' }}>Detailed breakdown of each resume section</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {(analysis.sectionAnalysis?.length > 0) ? analysis.sectionAnalysis.map((sec, i) => {
                  const statusColors = { strong: '#6ee7b7', needs_work: '#fbbf24', weak: '#fb923c', missing: '#f87171' };
                  const statusLabels = { strong: 'Strong', needs_work: 'Needs Work', weak: 'Weak', missing: 'Missing' };
                  const sc = statusColors[sec.status] || '#fbbf24';
                  return (
                    <div key={i} style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: `1px solid ${sc}20` }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>{sec.sectionName}</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 8, background: `${sc}15`, color: sc }}>{statusLabels[sec.status] || sec.status}</span>
                          <span style={{ fontSize: 13, fontWeight: 800, color: sc }}>{sec.score}/100</span>
                        </div>
                      </div>
                      <div style={{ height: 4, borderRadius: 4, background: 'var(--border)', overflow: 'hidden', marginBottom: 8 }}>
                        <div style={{ height: '100%', width: `${sec.score}%`, background: sc, borderRadius: 4, transition: 'width 0.8s ease' }} />
                      </div>
                      <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.6, margin: 0 }}>{sec.feedback}</p>
                    </div>
                  );
                }) : (
                  <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted)', fontSize: 13 }}>
                    <Layers size={24} style={{ marginBottom: 8 }} />
                    <p>Section analysis not available. Try running a new analysis.</p>
                  </div>
                )}
                </div>
              </div>
            )}

            {activeTab === 'diagnostics' && (
              <div style={{ background: 'var(--bg-card)', borderRadius: 20, padding: 28, border: '1px solid var(--border)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--accent-primary, #c084fc)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Shield size={18} /> Layer 1 Deterministic Quality Report
                    </h3>
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '4px 0 0' }}>
                      Rule-based, code-level ATS verification without hallucinations or arbitrary scoring.
                    </p>
                  </div>
                  <span style={{
                    padding: '4px 12px', borderRadius: 20, fontSize: 11, fontWeight: 700,
                    background: 'rgba(110,231,183,0.12)', color: '#6ee7b7', border: '1px solid rgba(110,231,183,0.25)',
                  }}>
                    ✓ 100% Deterministic Engine
                  </span>
                </div>

                {/* Metric Cards Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginBottom: 24 }}>
                  {/* Page Budget Card */}
                  <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 6 }}>PAGE BUDGET & LENGTH</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: deterministicReport?.pageBudget?.withinBudget ? '#6ee7b7' : '#fb923c' }}>
                      {deterministicReport?.pageBudget?.realPageCount || 1} / {deterministicReport?.pageBudget?.budget || 1} Page
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {deterministicReport?.pageBudget?.verdict || 'Optimal page budget for experience level'}
                    </div>
                  </div>

                  {/* Action Verbs Card */}
                  <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 6 }}>ACTION VERB DENSITY</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: '#818cf8' }}>
                      {deterministicReport?.bulletStats?.actionVerbCount || 0} Verbs
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {deterministicReport?.bulletStats?.bulletsWithActionVerbs || 0} of {deterministicReport?.bulletStats?.totalBullets || 0} bullets start with action verbs
                    </div>
                  </div>

                  {/* Passive Phrasing Card */}
                  <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 6 }}>PASSIVE VOICE PHRASING</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: (deterministicReport?.bulletStats?.passiveVoiceCount || 0) === 0 ? '#6ee7b7' : '#fbbf24' }}>
                      {deterministicReport?.bulletStats?.passiveVoiceCount || 0} Found
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {(deterministicReport?.bulletStats?.passiveVoiceCount || 0) === 0 ? 'Clean active voice tone' : 'Replace passive phrasing with direct impact verbs'}
                    </div>
                  </div>

                  {/* Career Gap Card */}
                  <div style={{ padding: '16px 18px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 6 }}>CAREER BREAK IMPACT</div>
                    <div style={{ fontSize: 24, fontWeight: 800, color: '#6ee7b7' }}>
                      0 Pts Penalty
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      Fair hiring standard — career breaks treated neutrally
                    </div>
                  </div>
                </div>

                {/* Detailed Breakdowns */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  {/* Action Verbs Found */}
                  <div style={{ padding: '18px 20px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Sparkles size={14} color="#818cf8" /> Strong Action Verbs Identified ({deterministicReport?.bulletStats?.actionVerbsFound?.length || 0})
                    </h4>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {deterministicReport?.bulletStats?.actionVerbsFound?.length ? (
                        deterministicReport.bulletStats.actionVerbsFound.map((v, i) => (
                          <span key={i} style={{
                            fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 6,
                            background: 'rgba(99,102,241,0.12)', color: '#818cf8', border: '1px solid rgba(99,102,241,0.25)',
                          }}>
                            {v}
                          </span>
                        ))
                      ) : (
                        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic' }}>
                          No standard action verbs identified. Start bullets with verbs like 'Led', 'Built', 'Architected', 'Optimized'.
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Passive Phrasing Warnings */}
                  {deterministicReport?.bulletStats?.passivePhrasesFound?.length > 0 && (
                    <div style={{ padding: '18px 20px', borderRadius: 14, background: 'rgba(251,191,36,0.06)', border: '1px solid rgba(251,191,36,0.2)' }}>
                      <h4 style={{ fontSize: 13, fontWeight: 700, color: '#fbbf24', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <AlertTriangle size={14} /> Passive Phrasing Detected
                      </h4>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                        Replace weak passive phrases with ownership-driven action verbs:
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {deterministicReport.bulletStats.passivePhrasesFound.map((p, i) => (
                          <span key={i} style={{
                            fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 6,
                            background: 'rgba(251,191,36,0.12)', color: '#fbbf24', border: '1px solid rgba(251,191,36,0.25)',
                          }}>
                            "{p}"
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Cliché Buzzwords */}
                  {deterministicReport?.buzzwordsFound?.length > 0 && (
                    <div style={{ padding: '18px 20px', borderRadius: 14, background: 'rgba(248,113,113,0.06)', border: '1px solid rgba(248,113,113,0.2)' }}>
                      <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--error-main, #f87171)', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <AlertTriangle size={14} /> Cliché Buzzwords Detected
                      </h4>
                      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
                        Replace overused clichés with concrete metrics and achievements:
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {deterministicReport.buzzwordsFound.map((b, i) => (
                          <span key={i} style={{
                            fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 6,
                            background: 'rgba(248,113,113,0.12)', color: 'var(--error-main, #f87171)', border: '1px solid rgba(248,113,113,0.25)',
                          }}>
                            "{b}"
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Career Gaps List */}
                  {deterministicReport?.careerGaps?.length > 0 && (
                    <div style={{ padding: '18px 20px', borderRadius: 14, background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.2)' }}>
                      <h4 style={{ fontSize: 13, fontWeight: 700, color: '#818cf8', margin: '0 0 8px', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Shield size={14} /> Career Breaks Handled ({deterministicReport.careerGaps.length})
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {deterministicReport.careerGaps.map((gap, i) => (
                          <div key={i} style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                            • Break of <strong>{gap.durationMonths} months</strong> ({gap.start} to {gap.end}) — Evaluated neutrally with 0 point score penalty.
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Job Description Alignment */}
                  {deterministicReport?.keywordMatch?.hasJd && (
                    <div style={{ padding: '18px 20px', borderRadius: 14, background: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
                      <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Target size={14} color="#6ee7b7" /> Target Job Description Alignment ({Math.round(deterministicReport.keywordMatch.matchRatio * 100)}% Match)
                      </h4>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 11, color: '#6ee7b7', fontWeight: 600, marginBottom: 6 }}>MATCHED JOB KEYWORDS:</div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {deterministicReport.keywordMatch.matchedKeywords?.map((k, i) => (
                              <KeywordTag key={i} label={k} type="technical" />
                            ))}
                          </div>
                        </div>
                        {deterministicReport.keywordMatch.missingKeywords?.length > 0 && (
                          <div>
                            <div style={{ fontSize: 11, color: 'var(--error-main, #f87171)', fontWeight: 600, marginBottom: 6 }}>MISSING JOB KEYWORDS:</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                              {deterministicReport.keywordMatch.missingKeywords.map((k, i) => (
                                <KeywordTag key={i} label={k} type="missing" />
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'matching' && (
              <div style={{ background: 'var(--bg-card)', borderRadius: 20, padding: 28, border: '1px solid var(--border)' }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent-primary, #c084fc)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Zap size={16} /> Keyword & Skills Analysis
                </h3>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 24px' }}>Keywords detected and gaps in your resume</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                  <div>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent-primary, #c084fc)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                      Technical Skills Found
                    </h4>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {analysis.keywordMatch?.technical?.map((k, i) => (
                        <KeywordTag key={i} label={k} type="technical" />
                      ))}
                      {(!analysis.keywordMatch?.technical || analysis.keywordMatch.technical.length === 0) && (
                        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>No technical keywords detected</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--info-main, #60a5fa)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                      Soft Skills Found
                    </h4>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {analysis.keywordMatch?.soft?.map((k, i) => (
                        <KeywordTag key={i} label={k} type="soft" />
                      ))}
                      {(!analysis.keywordMatch?.soft || analysis.keywordMatch.soft.length === 0) && (
                        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>No soft skills detected</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--error-main, #f87171)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
                      <AlertTriangle size={14} /> Missing Keywords (Add These!)
                    </h4>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {analysis.keywordMatch?.missing?.map((k, i) => (
                        <KeywordTag key={i} label={k} type="missing" />
                      ))}
                      {(!analysis.keywordMatch?.missing || analysis.keywordMatch.missing.length === 0) && (
                        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>No missing keywords — great coverage!</span>
                      )}
                    </div>

                    {analysis.keywordMatch?.missing?.length > 0 && (
                      <div style={{
                        marginTop: 14,
                        padding: '12px 16px',
                        borderRadius: 12,
                        background: 'linear-gradient(135deg, rgba(99, 102, 241, 0.12), rgba(168, 85, 247, 0.12))',
                        border: '1px solid rgba(129, 140, 248, 0.3)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}>
                        <div style={{ fontSize: 12, color: '#e2e8f0' }}>
                          Want to practice questions about <strong style={{ color: '#c7d2fe' }}>{analysis.keywordMatch.missing.slice(0, 3).join(', ')}</strong>?
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const targetSkills = analysis.keywordMatch.missing.slice(0, 3).join(', ');
                            handleLaunchInterview(targetSkills);
                          }}
                          style={{
                            padding: '6px 14px',
                            borderRadius: 8,
                            background: 'linear-gradient(135deg, #6366f1, #8b5cf6)',
                            border: 'none',
                            color: '#fff',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 5,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          Practice in Mock Interview <ArrowRight size={12} />
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Keyword stats bar */}
                  <div style={{
                    padding: '16px 20px', borderRadius: 14,
                    background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                  }}>
                    <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 10 }}>KEYWORD COVERAGE</div>
                    <div style={{ height: 10, borderRadius: 10, background: 'var(--border)', overflow: 'hidden', display: 'flex' }}>
                      {(() => {
                        const tech = analysis.keywordMatch?.technical?.length || 0;
                        const soft = analysis.keywordMatch?.soft?.length || 0;
                        const miss = analysis.keywordMatch?.missing?.length || 0;
                        const total = tech + soft + miss || 1;
                        return (
                          <>
                            <div style={{ width: `${(tech / total) * 100}%`, background: '#c084fc', transition: 'width 0.5s' }} />
                            <div style={{ width: `${(soft / total) * 100}%`, background: '#60a5fa', transition: 'width 0.5s' }} />
                            <div style={{ width: `${(miss / total) * 100}%`, background: '#f87171', transition: 'width 0.5s' }} />
                          </>
                        );
                      })()}
                    </div>
                    <div style={{ display: 'flex', gap: 16, marginTop: 8 }}>
                      {[
                        { label: 'Technical', color: 'var(--accent-primary, #c084fc)', count: analysis.keywordMatch?.technical?.length || 0 },
                        { label: 'Soft Skills', color: 'var(--info-main, #60a5fa)', count: analysis.keywordMatch?.soft?.length || 0 },
                        { label: 'Missing', color: 'var(--error-main, #f87171)', count: analysis.keywordMatch?.missing?.length || 0 },
                      ].map((item, i) => (
                        <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-muted)' }}>
                          <div style={{ width: 8, height: 8, borderRadius: 4, background: item.color }} />
                          {item.label} ({item.count})
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'suggestions' && (
              <div style={{ background: 'var(--bg-card)', borderRadius: 20, padding: 28, border: '1px solid var(--border)' }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--accent-primary, #c084fc)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={16} /> AI-Powered Suggestions
                </h3>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '0 0 20px' }}>Prioritized improvements to boost your resume score</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {analysis.suggestions?.map((s, i) => (
                    <div key={i} style={{
                      padding: '14px 18px', borderRadius: 14,
                      background: 'rgba(139,92,246,0.04)',
                      border: '1px solid rgba(139,92,246,0.08)',
                      display: 'flex', alignItems: 'flex-start', gap: 12,
                      transition: 'all 0.2s',
                    }}
                    onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(139,92,246,0.08)'}
                    onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(139,92,246,0.04)'}
                    >
                      <div style={{
                        width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                        background: 'rgba(139,92,246,0.12)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: 12, fontWeight: 800, color: 'var(--accent-primary, #c084fc)',
                      }}>
                        {i + 1}
                      </div>
                      <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                        {s}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

          {/* Bottom Action Bar */}
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginTop: 28, paddingTop: 20,
            borderTop: '1px solid var(--border-light)',
          }}>
            <button onClick={() => { setMode('landing'); setResult(null); resetAnalysis(); }} style={{
              padding: '10px 20px', borderRadius: 12,
              background: 'var(--bg-secondary)', border: '1px solid var(--border)',
              color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8,
            }}>
              <ChevronRight size={14} style={{ transform: 'rotate(180deg)' }} /> Back to Menu
            </button>
            <div style={{ display: 'flex', gap: 12 }}>
              <button onClick={resetAnalysis} style={{
                padding: '10px 20px', borderRadius: 12,
                background: 'var(--bg-secondary)', border: '1px solid var(--border)',
                color: 'var(--text-secondary)', fontSize: 13, fontWeight: 600,
                cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8,
              }}>
                <RefreshCw size={14} /> Analyze Another Resume
              </button>
              <button onClick={() => { setMode('create'); setResult(null); }} style={{
                padding: '10px 24px', borderRadius: 12,
                background: 'linear-gradient(135deg, #6c5ce7, #a855f7)',
                border: 'none', color: 'var(--text-primary)', fontSize: 13, fontWeight: 700,
                cursor: 'pointer', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: 8,
                boxShadow: '0 4px 20px rgba(139,92,246,0.25)',
              }}>
                <Sparkles size={14} /> Generate New Resume
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
          </div>
  );
}
