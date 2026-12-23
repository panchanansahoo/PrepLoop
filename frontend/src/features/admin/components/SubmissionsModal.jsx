import {
  AlertTriangle,
  BarChart3,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Loader2,
  Printer,
  RefreshCw,
  Shield,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import { getSubmissionDecision } from './AdminPrimitives';

export function SubmissionsModal({
  submissionsModalTab,
  setSubmissionsModalTab,
  activeSetForSubmissions,
  setActiveSetForSubmissions,
  submissionsList,
  submissionsLoading,
  attemptsList,
  attemptsLoading,
  expandedSubmissionId,
  setExpandedSubmissionId,
  submissionDecisionFilter,
  setSubmissionDecisionFilter,
  editingReviewNotes,
  setEditingReviewNotes,
  savingReviewId,
  handleToggleSetActive,
  handleToggleRequiresLogin,
  handleExportSubmissionsCsv,
  handleRefreshAttempts,
  handlePrintReport,
  handleSaveSubmissionReview,
  setViewingDossier,
  onClose,
}) {
  return (
    <div className="admin-modal-overlay" onClick={() => onClose()}>
      <div className="admin-modal" style={{ maxWidth: submissionsModalTab === 'matrix' ? '1120px' : '840px', width: '95%', maxHeight: '88vh', transition: 'max-width 0.2s ease' }} onClick={e => e.stopPropagation()}>
        <div className="admin-modal-header">
          <div>
            <h2>Submissions: {activeSetForSubmissions?.title}</h2>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '4px' }}>
              <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', margin: 0 }}>
                Candidates who completed this fixed-question voice interview
              </p>
              {activeSetForSubmissions && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <button
                    type="button"
                    onClick={async () => {
                      await handleToggleSetActive(activeSetForSubmissions);
                      setActiveSetForSubmissions(prev => ({ ...prev, is_active: !prev.is_active }));
                    }}
                    style={{
                      background: activeSetForSubmissions.is_active ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
                      color: activeSetForSubmissions.is_active ? '#86efac' : '#fca5a5',
                      border: 'none',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                    title="Toggle interview active status"
                  >
                    {activeSetForSubmissions.is_active ? 'Active' : 'Inactive'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await handleToggleRequiresLogin(activeSetForSubmissions);
                      setActiveSetForSubmissions(prev => ({ ...prev, requires_login: !prev.requires_login }));
                    }}
                    style={{
                      background: activeSetForSubmissions.requires_login ? 'rgba(99,102,241,0.15)' : 'rgba(16,185,129,0.15)',
                      color: activeSetForSubmissions.requires_login ? '#a5b4fc' : '#6ee7b7',
                      border: 'none',
                      padding: '2px 8px',
                      borderRadius: '4px',
                      fontSize: '11px',
                      fontWeight: 600,
                      cursor: 'pointer'
                    }}
                    title="Toggle require login / link-only"
                  >
                    {activeSetForSubmissions.requires_login ? 'Login Req.' : 'Link-Only'}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="admin-btn-sm"
              onClick={handleExportSubmissionsCsv}
              disabled={submissionsList.length === 0}
              style={{
                background: 'rgba(34,197,94,0.15)',
                color: '#86efac',
                border: '1px solid rgba(34,197,94,0.3)',
                padding: '6px 12px',
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                borderRadius: '6px',
                cursor: submissionsList.length === 0 ? 'not-allowed' : 'pointer',
                opacity: submissionsList.length === 0 ? 0.5 : 1,
              }}
              title="Download candidate responses as CSV"
            >
              <Download size={14} /> Export CSV
            </button>
            <button className="admin-modal-close" onClick={() => onClose()}>
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Modal Tabs: Submissions vs Live Roster vs Comparison Matrix */}
        <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid rgba(255,255,255,0.08)', padding: '0 24px', background: 'rgba(0,0,0,0.2)', overflowX: 'auto' }}>
          <button
            type="button"
            onClick={() => setSubmissionsModalTab('submissions')}
            style={{
              padding: '12px 16px',
              fontSize: '13px',
              fontWeight: '600',
              background: 'none',
              border: 'none',
              borderBottom: submissionsModalTab === 'submissions' ? '2px solid #6366f1' : '2px solid transparent',
              color: submissionsModalTab === 'submissions' ? '#fff' : 'rgba(255,255,255,0.5)',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Completed Submissions ({submissionsList.length})
          </button>
          <button
            type="button"
            onClick={() => setSubmissionsModalTab('matrix')}
            style={{
              padding: '12px 16px',
              fontSize: '13px',
              fontWeight: '600',
              background: 'none',
              border: 'none',
              borderBottom: submissionsModalTab === 'matrix' ? '2px solid #10b981' : '2px solid transparent',
              color: submissionsModalTab === 'matrix' ? '#fff' : 'rgba(255,255,255,0.5)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            <BarChart3 size={14} /> Side-by-Side Comparison Matrix ({submissionsList.length})
          </button>
          <button
            type="button"
            onClick={() => setSubmissionsModalTab('roster')}
            style={{
              padding: '12px 16px',
              fontSize: '13px',
              fontWeight: '600',
              background: 'none',
              border: 'none',
              borderBottom: submissionsModalTab === 'roster' ? '2px solid #38bdf8' : '2px solid transparent',
              color: submissionsModalTab === 'roster' ? '#fff' : 'rgba(255,255,255,0.5)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            Live Candidate Activity
            {attemptsList.filter(a => a.status === 'in_progress').length > 0 && (
              <span style={{ background: '#22c55e', color: '#fff', fontSize: '10px', padding: '1px 6px', borderRadius: '10px', fontWeight: '800' }}>
                {attemptsList.filter(a => a.status === 'in_progress').length} active
              </span>
            )}
          </button>
        </div>

        <div style={{ padding: '20px 24px 24px' }}>
          {submissionsModalTab === 'roster' ? (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
                <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                  <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    <strong>{attemptsList.length}</strong> Total Session{attemptsList.length === 1 ? '' : 's'}
                  </span>
                  <span style={{ fontSize: '13px', color: '#86efac', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#22c55e', display: 'inline-block' }}></span>
                    {attemptsList.filter(a => a.status === 'in_progress').length} In Progress
                  </span>
                  <span style={{ fontSize: '13px', color: '#93c5fd' }}>
                    {attemptsList.filter(a => a.status === 'submitted' || a.status === 'completed').length} Completed
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => handleRefreshAttempts(activeSetForSubmissions?.id)}
                  disabled={attemptsLoading}
                  style={{
                    background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.15)',
                    color: '#fff',
                    borderRadius: '6px',
                    padding: '4px 10px',
                    fontSize: '12px',
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <RefreshCw size={12} className={attemptsLoading ? 'spin' : ''} /> Refresh Live
                </button>
              </div>

              {attemptsLoading ? (
                <div className="admin-loading" style={{ padding: '40px 0' }}>
                  <Loader2 size={24} className="spin" />
                  <span>Checking active sessions...</span>
                </div>
              ) : attemptsList.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '48px 0', color: 'rgba(255,255,255,0.4)' }}>
                  <p style={{ fontSize: '14px', margin: 0 }}>No candidate sessions have started yet.</p>
                  <p style={{ fontSize: '12px', margin: '4px 0 0', color: 'rgba(255,255,255,0.3)' }}>
                    Share the join link with candidates to track live progress here.
                  </p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {attemptsList.map((att) => {
                    const isInProgress = att.status === 'in_progress';
                    const isSubmitted = att.status === 'submitted';
                    const isCompleted = att.status === 'completed';

                    const statusBadgeColor = isInProgress ? '#22c55e' : (isSubmitted || isCompleted) ? '#38bdf8' : '#94a3b8';
                    const statusBadgeBg = isInProgress ? 'rgba(34,197,94,0.12)' : (isSubmitted || isCompleted) ? 'rgba(56,189,248,0.12)' : 'rgba(255,255,255,0.05)';
                    const statusBadgeBorder = isInProgress ? 'rgba(34,197,94,0.3)' : (isSubmitted || isCompleted) ? 'rgba(56,189,248,0.3)' : 'rgba(255,255,255,0.1)';

                    return (
                      <div
                        key={att.id}
                        style={{
                          background: 'rgba(255,255,255,0.02)',
                          border: isInProgress ? '1px solid rgba(34,197,94,0.3)' : '1px solid rgba(255,255,255,0.06)',
                          borderRadius: '10px',
                          padding: '12px 16px',
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: '700',
                                color: statusBadgeColor,
                                background: statusBadgeBg,
                                border: `1px solid ${statusBadgeBorder}`,
                                padding: '3px 8px',
                                borderRadius: '6px',
                                textTransform: 'uppercase',
                                letterSpacing: '0.5px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                              }}
                            >
                              {isInProgress && <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#22c55e' }}></span>}
                              {(att.status || 'unknown').replace(/_/g, ' ')}
                            </span>
                            <span style={{ fontSize: '13px', fontWeight: '700', color: '#fff' }}>
                              Session <code>{(att.id || '').slice(0, 8)}...</code>
                            </span>
                          </div>

                          <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', marginTop: '4px' }}>
                            Started {new Date(att.startedAt).toLocaleTimeString()} · Stage: {att.stage || 'Technical'}
                          </div>
                        </div>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '13px', fontWeight: '700', color: '#38bdf8' }}>
                            Question {att.currentQuestionNumber} of {att.totalQuestions || '—'}
                          </div>
                          <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>
                            {att.answersCount} turn{att.answersCount === 1 ? '' : 's'} recorded
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : submissionsModalTab === 'matrix' ? (
            submissionsLoading ? (
              <div className="admin-loading" style={{ padding: '40px 0' }}>
                <Loader2 size={24} className="spin" />
                <span>Loading candidate responses...</span>
              </div>
            ) : submissionsList.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '48px 0', color: 'rgba(255,255,255,0.4)' }}>
                <p style={{ fontSize: '14px', margin: 0 }}>No candidate submissions yet to compare.</p>
                <p style={{ fontSize: '12px', margin: '4px 0 0', color: 'rgba(255,255,255,0.3)' }}>
                  Share this interview link with candidates. Once they submit, their responses will appear side-by-side.
                </p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto', paddingBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                  <span style={{ fontSize: '13px', color: 'rgba(255,255,255,0.7)' }}>
                    Comparing <strong>{submissionsList.length}</strong> candidate submissions across <strong>{Array.isArray(activeSetForSubmissions?.questions) ? activeSetForSubmissions.questions.length : 0}</strong> questions
                  </span>
                  <button
                    type="button"
                    className="admin-btn-sm"
                    onClick={handleExportSubmissionsCsv}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: 'rgba(34,197,94,0.12)', color: '#86efac', border: '1px solid rgba(34,197,94,0.3)', padding: '5px 10px', borderRadius: '6px', cursor: 'pointer' }}
                  >
                    <Download size={13} /> Export Comparison
                  </button>
                </div>

                <table style={{ width: '100%', minWidth: `${Math.max(640, submissionsList.length * 280 + 220)}px`, borderCollapse: 'separate', borderSpacing: 0, border: '1px solid rgba(255,255,255,0.08)', borderRadius: '12px', overflow: 'hidden' }}>
                  <thead>
                    <tr style={{ background: 'rgba(255,255,255,0.03)' }}>
                      <th style={{ padding: '14px 16px', textAlign: 'left', fontSize: '12px', textTransform: 'uppercase', color: '#94a3b8', width: '220px', borderBottom: '1px solid rgba(255,255,255,0.08)', position: 'sticky', left: 0, background: '#0f172a', zIndex: 2 }}>
                        Evaluation Metric
                      </th>
                      {submissionsList.map((sub) => {
                        const score = sub.overall_score || 0;
                        const scoreColor = score >= 70 ? '#22c55e' : score >= 50 ? '#f59e0b' : '#ef4444';
                        const decision = sub.scores?.decision || (score >= 70 ? 'qualified' : score >= 55 ? 'review_needed' : 'rejected');

                        return (
                          <th key={sub.id} style={{ padding: '14px 16px', textAlign: 'left', borderBottom: '1px solid rgba(255,255,255,0.08)', borderLeft: '1px solid rgba(255,255,255,0.06)', minWidth: '260px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '4px' }}>
                              <div style={{ fontWeight: '700', color: '#fff', fontSize: '14px' }}>
                                {sub.user_name || sub.user_email?.split('@')[0] || 'Candidate'}
                              </div>
                              <button
                                type="button"
                                onClick={() => handlePrintReport(sub)}
                                style={{ background: 'none', border: 'none', color: '#818cf8', cursor: 'pointer', padding: '2px' }}
                                title="Print candidate assessment report"
                              >
                                <Printer size={13} />
                              </button>
                            </div>
                            <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', marginBottom: '8px' }}>
                              {sub.user_email || 'Direct Session'}
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '13px', fontWeight: '800', color: scoreColor, background: `${scoreColor}18`, padding: '2px 8px', borderRadius: '4px', border: `1px solid ${scoreColor}40` }}>
                                {score} / 100
                              </span>
                              <span style={{ fontSize: '10px', fontWeight: '700', textTransform: 'uppercase', padding: '2px 6px', borderRadius: '4px', background: decision === 'qualified' ? 'rgba(34,197,94,0.15)' : decision === 'rejected' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)', color: decision === 'qualified' ? '#86efac' : decision === 'rejected' ? '#fca5a5' : '#fcd34d' }}>
                                {decision.replace('_', ' ')}
                              </span>
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {/* Proctoring & Integrity Row */}
                    <tr style={{ background: 'rgba(255,255,255,0.01)' }}>
                      <td style={{ padding: '12px 16px', fontSize: '12px', fontWeight: '700', color: '#a5b4fc', borderBottom: '1px solid rgba(255,255,255,0.06)', position: 'sticky', left: 0, background: '#0f172a', zIndex: 1 }}>
                        🛡️ Proctoring Telemetry
                      </td>
                      {submissionsList.map((sub) => {
                        const integrity = sub.scores?.integrity || {};
                        const tabSwitches = integrity.tabSwitchCount || 0;
                        const pastes = integrity.pasteCount || 0;
                        const isClean = tabSwitches === 0 && pastes === 0;

                        return (
                          <td key={`integrity-${sub.id}`} style={{ padding: '12px 16px', fontSize: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)', borderLeft: '1px solid rgba(255,255,255,0.06)' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: isClean ? '#86efac' : tabSwitches <= 2 ? '#fcd34d' : '#fca5a5', fontWeight: '600' }}>
                              <Shield size={13} />
                              <span>{isClean ? 'Clean Focus' : `${tabSwitches} switches, ${pastes} pastes`}</span>
                            </div>
                            <div style={{ fontSize: '10px', color: 'rgba(255,255,255,0.4)', marginTop: '2px' }}>
                              Confidence: {integrity.integrityRating ? integrity.integrityRating.toUpperCase() : (isClean ? 'HIGH (100%)' : 'MODERATE')}
                            </div>
                          </td>
                        );
                      })}
                    </tr>

                    {/* Duration & Timestamp Row */}
                    <tr>
                      <td style={{ padding: '12px 16px', fontSize: '12px', fontWeight: '700', color: '#a5b4fc', borderBottom: '1px solid rgba(255,255,255,0.06)', position: 'sticky', left: 0, background: '#0f172a', zIndex: 1 }}>
                        ⏱️ Duration & Date
                      </td>
                      {submissionsList.map((sub) => (
                        <td key={`meta-${sub.id}`} style={{ padding: '12px 16px', fontSize: '12px', borderBottom: '1px solid rgba(255,255,255,0.06)', borderLeft: '1px solid rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.7)' }}>
                          <div>{Math.round((sub.duration || 0) / 60)} minutes</div>
                          <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>
                            {new Date(sub.completed_at || sub.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </div>
                        </td>
                      ))}
                    </tr>

                    {/* Recruiter Notes Row */}
                    <tr style={{ background: 'rgba(255,255,255,0.01)' }}>
                      <td style={{ padding: '12px 16px', fontSize: '12px', fontWeight: '700', color: '#a5b4fc', borderBottom: '1px solid rgba(255,255,255,0.06)', position: 'sticky', left: 0, background: '#0f172a', zIndex: 1 }}>
                        📝 Recruiter Notes
                      </td>
                      {submissionsList.map((sub) => (
                        <td key={`notes-${sub.id}`} style={{ padding: '12px 16px', fontSize: '11px', borderBottom: '1px solid rgba(255,255,255,0.06)', borderLeft: '1px solid rgba(255,255,255,0.06)', color: sub.scores?.reviewerNotes ? '#e2e8f0' : 'rgba(255,255,255,0.3)', fontStyle: sub.scores?.reviewerNotes ? 'normal' : 'italic' }}>
                          {sub.scores?.reviewerNotes || 'No notes added'}
                        </td>
                      ))}
                    </tr>

                    {/* Question Rows */}
                    {Array.isArray(activeSetForSubmissions?.questions) && activeSetForSubmissions.questions.map((qObj, qIdx) => (
                      <tr key={`q-row-${qIdx}`}>
                        <td style={{ padding: '14px 16px', verticalAlign: 'top', borderBottom: '1px solid rgba(255,255,255,0.06)', position: 'sticky', left: 0, background: '#0f172a', zIndex: 1 }}>
                          <div style={{ fontSize: '11px', fontWeight: '700', color: '#38bdf8', textTransform: 'uppercase', marginBottom: '2px' }}>
                            Question {qIdx + 1}
                          </div>
                          <div style={{ fontSize: '12px', fontWeight: '600', color: '#fff', lineHeight: 1.4, maxWidth: '200px' }}>
                            {qObj.question}
                          </div>
                          {qObj.expectedTopics && (
                            <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '4px' }}>
                              <strong>Rubric:</strong> {Array.isArray(qObj.expectedTopics) ? qObj.expectedTopics.join(', ') : qObj.expectedTopics}
                            </div>
                          )}
                        </td>
                        {submissionsList.map((sub) => {
                          const breakdownItem = sub.scores?.breakdown?.find(b => b.questionIndex === qIdx + 1);
                          const qScore = breakdownItem?.score;
                          const qScoreColor = typeof qScore === 'number' ? (qScore >= 70 ? '#22c55e' : qScore >= 50 ? '#f59e0b' : '#ef4444') : '#fff';
                          const answerExcerpt = breakdownItem?.answer || sub.responses?.find(r => r.role === 'candidate' && r.question_index === qIdx)?.content || '';

                          return (
                            <td key={`q-${qIdx}-${sub.id}`} style={{ padding: '14px 16px', verticalAlign: 'top', borderBottom: '1px solid rgba(255,255,255,0.06)', borderLeft: '1px solid rgba(255,255,255,0.06)' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                <span style={{ fontSize: '13px', fontWeight: '800', color: qScoreColor }}>
                                  {typeof qScore === 'number' ? `${qScore} / 100` : '—'}
                                </span>
                                {breakdownItem?.elapsedSeconds > 0 && (
                                  <span style={{ fontSize: '10px', color: 'rgba(255,255,255,0.4)' }}>
                                    {breakdownItem.elapsedSeconds}s
                                  </span>
                                )}
                              </div>

                              {/* Topic Pills */}
                              {breakdownItem && ((breakdownItem.coveredTopics?.length > 0) || (breakdownItem.missedTopics?.length > 0)) && (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginBottom: '8px' }}>
                                  {breakdownItem.coveredTopics?.map((t, idx) => (
                                    <span key={`m-cov-${idx}`} style={{ fontSize: '10px', color: '#86efac', background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.25)', padding: '1px 5px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                                      ✓ {t}
                                    </span>
                                  ))}
                                  {breakdownItem.missedTopics?.map((t, idx) => (
                                    <span key={`m-mis-${idx}`} style={{ fontSize: '10px', color: '#fca5a5', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', padding: '1px 5px', borderRadius: '4px', display: 'inline-flex', alignItems: 'center', gap: '2px' }}>
                                      ✗ {t}
                                    </span>
                                  ))}
                                </div>
                              )}

                              {answerExcerpt ? (
                                <div style={{ fontSize: '11px', color: '#cbd5e1', lineHeight: '1.4', background: 'rgba(0,0,0,0.25)', padding: '8px', borderRadius: '6px', maxHeight: '110px', overflowY: 'auto', fontStyle: 'italic' }}>
                                  &ldquo;{answerExcerpt}&rdquo;
                                </div>
                              ) : (
                                <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.3)', fontStyle: 'italic' }}>No response recorded</div>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : submissionsLoading ? (
            <div className="admin-loading" style={{ padding: '40px 0' }}>
              <Loader2 size={24} className="spin" />
              <span>Loading candidate responses...</span>
            </div>
          ) : submissionsList.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '48px 0', color: 'rgba(255,255,255,0.4)' }}>
              <p style={{ fontSize: '14px', margin: 0 }}>No candidates have submitted this interview yet.</p>
              <p style={{ fontSize: '12px', margin: '4px 0 0', color: 'rgba(255,255,255,0.3)' }}>
                Candidate Token: <code>{activeSetForSubmissions?.share_code}</code>
              </p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {/* Decision Filter Pills */}
              <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', marginRight: '4px' }}>Filter:</span>
                <button
                  type="button"
                  onClick={() => setSubmissionDecisionFilter('all')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    background: submissionDecisionFilter === 'all' ? '#6366f1' : 'rgba(255,255,255,0.05)',
                    color: '#fff',
                    border: 'none',
                  }}
                >
                  All ({submissionsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubmissionDecisionFilter('qualified')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    background: submissionDecisionFilter === 'qualified' ? '#22c55e' : 'rgba(34,197,94,0.1)',
                    color: submissionDecisionFilter === 'qualified' ? '#fff' : '#86efac',
                    border: '1px solid rgba(34,197,94,0.3)',
                  }}
                >
                  ✓ Qualified ({submissionsList.filter(s => getSubmissionDecision(s) === 'qualified').length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubmissionDecisionFilter('review_needed')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    background: submissionDecisionFilter === 'review_needed' ? '#f59e0b' : 'rgba(245,158,11,0.1)',
                    color: submissionDecisionFilter === 'review_needed' ? '#fff' : '#fcd34d',
                    border: '1px solid rgba(245,158,11,0.3)',
                  }}
                >
                  Review Needed ({submissionsList.filter(s => getSubmissionDecision(s) === 'review_needed').length})
                </button>
                <button
                  type="button"
                  onClick={() => setSubmissionDecisionFilter('rejected')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    background: submissionDecisionFilter === 'rejected' ? '#ef4444' : 'rgba(239,68,68,0.1)',
                    color: submissionDecisionFilter === 'rejected' ? '#fff' : '#fca5a5',
                    border: '1px solid rgba(239,68,68,0.3)',
                  }}
                >
                  Rejected ({submissionsList.filter(s => getSubmissionDecision(s) === 'rejected').length})
                </button>
              </div>

              {submissionsList
                .filter(sub => {
                  if (submissionDecisionFilter === 'all') return true;
                  return getSubmissionDecision(sub) === submissionDecisionFilter;
                })
                .map(sub => {
                const isExpanded = expandedSubmissionId === sub.id;
                const score = sub.overall_score || 0;
                const scoreColor = score >= 70 ? '#22c55e' : score >= 50 ? '#f59e0b' : '#ef4444';
                const decision = getSubmissionDecision(sub);

                return (
                  <div
                    key={sub.id}
                    style={{
                      background: 'rgba(255,255,255,0.02)',
                      border: '1px solid rgba(255,255,255,0.06)',
                      borderRadius: '12px',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        padding: '14px 18px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                      }}
                      onClick={() => setExpandedSubmissionId(isExpanded ? null : sub.id)}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: '700', color: '#fff', fontSize: '14px' }}>
                            {sub.user_name || sub.user_email || 'Candidate (Guest)'}
                          </span>
                          {decision === 'qualified' && (
                            <span style={{ background: 'rgba(34,197,94,0.15)', color: '#86efac', border: '1px solid rgba(34,197,94,0.3)', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                              ✓ Qualified
                            </span>
                          )}
                          {decision === 'review_needed' && (
                            <span style={{ background: 'rgba(245,158,11,0.15)', color: '#fcd34d', border: '1px solid rgba(245,158,11,0.3)', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                              Review Needed
                            </span>
                          )}
                          {decision === 'rejected' && (
                            <span style={{ background: 'rgba(239,68,68,0.15)', color: '#fca5a5', border: '1px solid rgba(239,68,68,0.3)', padding: '2px 7px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                              Rejected
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', marginTop: '2px' }}>
                          {sub.user_email || 'Direct link session'} · {new Date(sub.completed_at || sub.created_at).toLocaleString()}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                        {sub.scores?.integrity && (
                          <div>
                            {sub.scores.integrity.tabSwitchCount === 0 && (sub.scores.integrity.pasteCount || 0) === 0 ? (
                              <span style={{ fontSize: '11px', fontWeight: '700', color: '#22c55e', background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.25)', padding: '4px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <Shield size={11} /> Clean Focus (0 switches, 0 pastes)
                              </span>
                            ) : sub.scores.integrity.integrityRating === 'moderate' ? (
                              <span style={{ fontSize: '11px', fontWeight: '700', color: '#f59e0b', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.25)', padding: '4px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <AlertTriangle size={11} /> {sub.scores.integrity.tabSwitchCount} Switch{sub.scores.integrity.tabSwitchCount === 1 ? '' : 'es'}{sub.scores.integrity.pasteCount > 0 ? `, ${sub.scores.integrity.pasteCount} Paste${sub.scores.integrity.pasteCount === 1 ? '' : 's'}` : ''}
                              </span>
                            ) : (
                              <span style={{ fontSize: '11px', fontWeight: '700', color: '#ef4444', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', padding: '4px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                <AlertTriangle size={11} /> Flagged: {sub.scores.integrity.tabSwitchCount} Switch{sub.scores.integrity.tabSwitchCount === 1 ? '' : 'es'}{sub.scores.integrity.pasteCount > 0 ? `, ${sub.scores.integrity.pasteCount} Paste${sub.scores.integrity.pasteCount === 1 ? '' : 's'}` : ''}
                              </span>
                            )}
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewingDossier(sub);
                          }}
                          style={{
                            background: 'linear-gradient(135deg, rgba(99,102,241,0.2) 0%, rgba(168,85,247,0.2) 100%)',
                            border: '1px solid rgba(168,85,247,0.4)',
                            color: '#e9d5ff',
                            borderRadius: '8px',
                            padding: '5px 10px',
                            fontSize: '12px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontWeight: '600',
                          }}
                          title="View Executive Summary & Topic Breakdown Dossier"
                        >
                          <Sparkles size={13} /> Dossier
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handlePrintReport(sub);
                          }}
                          style={{
                            background: 'rgba(99,102,241,0.12)',
                            border: '1px solid rgba(99,102,241,0.3)',
                            color: '#a5b4fc',
                            borderRadius: '8px',
                            padding: '5px 10px',
                            fontSize: '12px',
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            fontWeight: '600',
                          }}
                          title="Print / Save PDF Evaluation Report"
                        >
                          <Printer size={13} /> Print
                        </button>

                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '15px', fontWeight: '800', color: scoreColor }}>
                            {score} / 100
                          </div>
                          <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>
                            {Math.round((sub.duration || 0) / 60)} mins elapsed
                          </div>
                        </div>
                        <button
                          style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.6)', cursor: 'pointer' }}
                        >
                          {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                        </button>
                      </div>
                    </div>

                    {/* Expanded conversation */}
                    {isExpanded && (
                      <div style={{ padding: '0 18px 18px', borderTop: '1px solid rgba(255,255,255,0.04)', background: 'rgba(0,0,0,0.15)' }}>
                        {/* AI 3-Bullet Executive Summary if present */}
                        {sub.scores?.executiveSummary && (
                          <div style={{ marginTop: '16px', marginBottom: '18px', background: 'rgba(99,102,241,0.08)', border: '1px solid rgba(99,102,241,0.25)', borderRadius: '10px', padding: '14px 16px' }}>
                            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#a5b4fc', fontWeight: '800', letterSpacing: '0.5px', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Sparkles size={14} /> AI Executive Summary
                            </div>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px', color: '#e2e8f0', lineHeight: '1.5' }}>
                              <div><strong style={{ color: '#86efac' }}>Key Strengths:</strong> {sub.scores.executiveSummary.keyStrengths || (Array.isArray(sub.scores.executiveSummary.bullets) && sub.scores.executiveSummary.bullets[0]?.replace(/^Key Strengths:\s*/i, ''))}</div>
                              <div><strong style={{ color: '#fde047' }}>Growth Areas:</strong> {sub.scores.executiveSummary.growthAreas || (Array.isArray(sub.scores.executiveSummary.bullets) && sub.scores.executiveSummary.bullets[1]?.replace(/^Growth Areas:\s*/i, ''))}</div>
                              <div><strong style={{ color: '#93c5fd' }}>Hiring Recommendation:</strong> {sub.scores.executiveSummary.hiringRecommendation || (Array.isArray(sub.scores.executiveSummary.bullets) && sub.scores.executiveSummary.bullets[2]?.replace(/^Hiring Recommendation:\s*/i, ''))}</div>
                            </div>
                          </div>
                        )}
                        {/* Proctoring Visual Telemetry Snapshots */}
                        {Array.isArray(sub.scores?.integrity?.snapshots) && sub.scores.integrity.snapshots.length > 0 && (
                          <div style={{ marginTop: '16px', marginBottom: '20px' }}>
                            <h4 style={{ fontSize: '12px', textTransform: 'uppercase', color: '#a78bfa', letterSpacing: '0.5px', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                              <Camera size={14} /> 📸 Proctoring Visual Telemetry ({sub.scores.integrity.snapshots.length} Checkpoints)
                            </h4>
                            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
                              {sub.scores.integrity.snapshots.map((snap, snapIdx) => (
                                <div key={snapIdx} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '6px', textAlign: 'center' }}>
                                  <img
                                    src={snap.thumbnail}
                                    alt={`Proctoring Checkpoint ${snapIdx + 1}`}
                                    style={{ width: '120px', height: '90px', objectFit: 'cover', borderRadius: '4px', display: 'block' }}
                                  />
                                  <div style={{ fontSize: '10px', fontWeight: '700', color: '#38bdf8', marginTop: '4px', textTransform: 'capitalize' }}>
                                    {(snap.trigger || 'checkpoint').replace(/_/g, ' ')}
                                  </div>
                                  <div style={{ fontSize: '9px', color: 'rgba(255,255,255,0.4)' }}>
                                    {new Date(snap.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Question Topic Breakdown */}
                        {Array.isArray(sub.scores?.breakdown) && sub.scores.breakdown.length > 0 && (
                          <div style={{ marginTop: '16px', marginBottom: '20px' }}>
                            <h4 style={{ fontSize: '12px', textTransform: 'uppercase', color: '#38bdf8', letterSpacing: '0.5px', margin: '0 0 12px' }}>
                              🎯 Question-by-Question Topic Coverage & Scoring
                            </h4>
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                              {sub.scores.breakdown.map((q, qIdx) => (
                                <div
                                  key={qIdx}
                                  style={{
                                    background: 'rgba(255,255,255,0.02)',
                                    border: '1px solid rgba(255,255,255,0.06)',
                                    borderRadius: '10px',
                                    padding: '12px 14px',
                                  }}
                                >
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', marginBottom: '8px' }}>
                                    <div style={{ fontSize: '13px', fontWeight: '700', color: '#fff' }}>
                                      Q{q.questionIndex}: {q.question}
                                    </div>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                                      <span style={{ fontSize: '12px', fontWeight: '800', color: q.score >= 70 ? '#22c55e' : q.score >= 50 ? '#f59e0b' : '#ef4444' }}>
                                        {q.score} / 100
                                      </span>
                                      {q.elapsedSeconds > 0 && (
                                        <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>
                                          {q.elapsedSeconds}s
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {/* Expected Topics Pills */}
                                  {((Array.isArray(q.coveredTopics) && q.coveredTopics.length > 0) || (Array.isArray(q.missedTopics) && q.missedTopics.length > 0)) && (
                                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginBottom: '10px' }}>
                                      {q.coveredTopics?.map((t, idx) => (
                                        <span key={`cov-${idx}`} style={{ fontSize: '11px', color: '#86efac', background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.25)', padding: '2px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                          <CheckCircle2 size={10} /> {t}
                                        </span>
                                      ))}
                                      {q.missedTopics?.map((t, idx) => (
                                        <span key={`mis-${idx}`} style={{ fontSize: '11px', color: '#fca5a5', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', padding: '2px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                                          <XCircle size={10} /> {t}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  <div style={{ fontSize: '12px', color: '#cbd5e1', lineHeight: '1.5', background: 'rgba(0,0,0,0.2)', padding: '8px 10px', borderRadius: '6px', fontStyle: 'italic' }}>
                                    &ldquo;{q.answer}&rdquo;
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        <h4 style={{ fontSize: '12px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)', margin: '16px 0 10px' }}>
                          Interview Transcript & Answers ({Array.isArray(sub.responses) ? sub.responses.length : 0} turns)
                        </h4>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '350px', overflowY: 'auto' }}>
                          {Array.isArray(sub.responses) && sub.responses.map((turn, tIdx) => (
                            <div
                              key={tIdx}
                              style={{
                                padding: '10px 12px',
                                borderRadius: '8px',
                                fontSize: '13px',
                                lineHeight: '1.5',
                                background: turn.role === 'candidate' ? 'rgba(99,102,241,0.08)' : 'rgba(255,255,255,0.03)',
                                borderLeft: turn.role === 'candidate' ? '3px solid #6366f1' : '3px solid rgba(255,255,255,0.2)',
                              }}
                            >
                              <div style={{ fontSize: '11px', fontWeight: '700', color: turn.role === 'candidate' ? '#a5b4fc' : '#94a3b8', marginBottom: '3px', textTransform: 'capitalize' }}>
                                {turn.role === 'candidate' ? (sub.user_name || 'Candidate') : 'AI Interviewer'}
                                {turn.question_index !== undefined && (
                                  <span style={{ marginLeft: '6px', opacity: 0.7, fontWeight: 500 }}>
                                    (Question {turn.question_index + 1})
                                  </span>
                                )}
                              </div>
                              <div style={{ color: '#fff', whiteSpace: 'pre-wrap' }}>
                                {turn.content || turn.text || '—'}
                              </div>
                            </div>
                          ))}
                          {(!Array.isArray(sub.responses) || sub.responses.length === 0) && (
                            <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.4)', margin: 0 }}>
                              No transcript recorded for this session.
                            </p>
                          )}
                        </div>

                        {/* Recruiter Evaluation Notes & Decision Panel */}
                        <div style={{ marginTop: '18px', padding: '14px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                            <h4 style={{ fontSize: '12px', textTransform: 'uppercase', color: '#a5b4fc', letterSpacing: '0.5px', margin: 0 }}>
                              📝 Recruiter Review & Decision
                            </h4>
                            <div style={{ display: 'flex', gap: '6px' }}>
                              <button
                                type="button"
                                onClick={() => handleSaveSubmissionReview(sub.id, editingReviewNotes[sub.id] ?? sub.scores?.reviewerNotes ?? '', 'qualified')}
                                disabled={savingReviewId === sub.id}
                                style={{ padding: '3px 8px', fontSize: '11px', borderRadius: '4px', background: (sub.scores?.decision || decision) === 'qualified' ? '#22c55e' : 'rgba(34,197,94,0.12)', color: (sub.scores?.decision || decision) === 'qualified' ? '#fff' : '#86efac', border: '1px solid rgba(34,197,94,0.3)', cursor: 'pointer', fontWeight: '700' }}
                              >
                                ✓ Qualified
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveSubmissionReview(sub.id, editingReviewNotes[sub.id] ?? sub.scores?.reviewerNotes ?? '', 'review_needed')}
                                disabled={savingReviewId === sub.id}
                                style={{ padding: '3px 8px', fontSize: '11px', borderRadius: '4px', background: (sub.scores?.decision || decision) === 'review_needed' ? '#f59e0b' : 'rgba(245,158,11,0.12)', color: (sub.scores?.decision || decision) === 'review_needed' ? '#fff' : '#fcd34d', border: '1px solid rgba(245,158,11,0.3)', cursor: 'pointer', fontWeight: '700' }}
                              >
                                Review
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveSubmissionReview(sub.id, editingReviewNotes[sub.id] ?? sub.scores?.reviewerNotes ?? '', 'rejected')}
                                disabled={savingReviewId === sub.id}
                                style={{ padding: '3px 8px', fontSize: '11px', borderRadius: '4px', background: (sub.scores?.decision || decision) === 'rejected' ? '#ef4444' : 'rgba(239,68,68,0.12)', color: (sub.scores?.decision || decision) === 'rejected' ? '#fff' : '#fca5a5', border: '1px solid rgba(239,68,68,0.3)', cursor: 'pointer', fontWeight: '700' }}
                              >
                                Reject
                              </button>
                            </div>
                          </div>

                          <textarea
                            rows={2}
                            value={editingReviewNotes[sub.id] !== undefined ? editingReviewNotes[sub.id] : (sub.scores?.reviewerNotes || '')}
                            onChange={(e) => setEditingReviewNotes({ ...editingReviewNotes, [sub.id]: e.target.value })}
                            placeholder="Add private evaluation notes for this candidate (e.g. strong technical grasp, proceed to final interview)..."
                            style={{ width: '100%', fontSize: '12px', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '6px', padding: '8px 10px', color: '#fff', resize: 'vertical' }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8px' }}>
                            <button
                              type="button"
                              onClick={() => handleSaveSubmissionReview(sub.id, editingReviewNotes[sub.id] ?? sub.scores?.reviewerNotes ?? '', sub.scores?.decision || decision)}
                              disabled={savingReviewId === sub.id}
                              style={{ padding: '5px 14px', fontSize: '12px', borderRadius: '6px', background: '#6366f1', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: '600' }}
                            >
                              {savingReviewId === sub.id ? 'Saving...' : 'Save Notes'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
