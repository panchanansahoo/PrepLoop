import { CheckCircle2, Printer, Shield, X, XCircle } from 'lucide-react';

export function PrintableReportModal({ printingSubmission, activeSetForSubmissions, onClose }) {
  return (
    <div
      className="admin-modal-overlay"
      onClick={onClose}
      style={{ zIndex: 1200 }}
    >
      <div
        className="admin-modal"
        id="printable-assessment-report"
        style={{
          maxWidth: '850px',
          width: '92%',
          maxHeight: '90vh',
          background: '#0f172a',
          color: '#f8fafc',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: '16px',
          padding: '32px',
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with Print & Close controls */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid rgba(255,255,255,0.08)', paddingBottom: '20px', marginBottom: '24px' }}>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: '#6366f1', fontWeight: '800' }}>
              PrepLoop Verified Assessment Report
            </div>
            <h2 style={{ fontSize: '22px', fontWeight: '800', margin: '4px 0 0', color: '#fff' }}>
              {activeSetForSubmissions?.title || 'Private Interview Assessment'}
            </h2>
            <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.5)', marginTop: '4px' }}>
              Session Code: <code style={{ color: '#38bdf8' }}>{activeSetForSubmissions?.share_code || '—'}</code> · Type: {activeSetForSubmissions?.interview_type || 'Technical'}
            </div>
          </div>

          <div className="print-hide" style={{ display: 'flex', gap: '10px' }}>
            <button
              type="button"
              onClick={() => window.print()}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '8px 16px',
                background: '#6366f1',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                fontWeight: '600',
                cursor: 'pointer',
                fontSize: '13px',
              }}
            >
              <Printer size={15} /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: 'rgba(255,255,255,0.08)',
                color: '#fff',
                border: 'none',
                borderRadius: '8px',
                padding: '8px',
                cursor: 'pointer',
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Candidate & Integrity Overview Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', fontWeight: '700' }}>Candidate</div>
            <div style={{ fontSize: '15px', fontWeight: '700', color: '#fff', marginTop: '4px' }}>
              {printingSubmission.user_name || 'Guest Candidate'}
            </div>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)' }}>
              {printingSubmission.user_email || 'Direct invite link'}
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', fontWeight: '700' }}>Performance Score</div>
            <div style={{ fontSize: '20px', fontWeight: '800', marginTop: '2px', color: (printingSubmission.overall_score || 0) >= 70 ? '#22c55e' : (printingSubmission.overall_score || 0) >= 50 ? '#f59e0b' : '#ef4444' }}>
              {printingSubmission.overall_score || 0} <span style={{ fontSize: '13px', fontWeight: '500', color: 'rgba(255,255,255,0.4)' }}>/ 100</span>
            </div>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)' }}>
              Duration: {Math.round((printingSubmission.duration || 0) / 60)} minutes
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', fontWeight: '700' }}>Session Integrity</div>
            <div style={{ fontSize: '15px', fontWeight: '700', marginTop: '4px', display: 'flex', alignItems: 'center', gap: '6px', color: (printingSubmission.scores?.integrity?.tabSwitchCount || 0) === 0 && (printingSubmission.scores?.integrity?.pasteCount || 0) === 0 ? '#22c55e' : (printingSubmission.scores?.integrity?.tabSwitchCount || 0) <= 2 ? '#f59e0b' : '#ef4444' }}>
              <Shield size={16} />
              {(printingSubmission.scores?.integrity?.tabSwitchCount || 0) === 0 && (printingSubmission.scores?.integrity?.pasteCount || 0) === 0
                ? 'Clean Focus (0 switches, 0 pastes)'
                : `${printingSubmission.scores?.integrity?.tabSwitchCount || 0} Switch(es) · ${printingSubmission.scores?.integrity?.pasteCount || 0} Paste(s)`}
            </div>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)' }}>
              Completed: {new Date(printingSubmission.completed_at || printingSubmission.created_at).toLocaleDateString()}
            </div>
          </div>

          <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', padding: '14px 16px' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', fontWeight: '700' }}>Hiring Status</div>
            <div style={{ fontSize: '15px', fontWeight: '800', marginTop: '4px', textTransform: 'uppercase', letterSpacing: '0.5px', color: (printingSubmission.scores?.decision || 'qualified') === 'qualified' ? '#22c55e' : (printingSubmission.scores?.decision === 'review_needed' ? '#f59e0b' : '#ef4444') }}>
              {(printingSubmission.scores?.decision || (printingSubmission.overall_score >= 70 ? 'qualified' : 'review_needed')).replace('_', ' ')}
            </div>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)' }}>
              Target: {printingSubmission.scores?.passingScore ?? 70}%
            </div>
          </div>
        </div>

        {printingSubmission.scores?.reviewerNotes && (
          <div style={{ marginBottom: '24px', padding: '14px 16px', borderRadius: '10px', background: 'rgba(99,102,241,0.06)', border: '1px solid rgba(99,102,241,0.2)' }}>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', color: '#a5b4fc', fontWeight: '800', marginBottom: '4px' }}>
              Recruiter Reviewer Notes
            </div>
            <div style={{ fontSize: '13px', color: '#fff', lineHeight: '1.5' }}>
              {printingSubmission.scores.reviewerNotes}
            </div>
          </div>
        )}

        {/* Proctoring Visual Snapshots */}
        {Array.isArray(printingSubmission.scores?.integrity?.snapshots) && printingSubmission.scores.integrity.snapshots.length > 0 && (
          <div style={{ marginBottom: '24px' }}>
            <h3 style={{ fontSize: '13px', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#a78bfa', margin: '0 0 10px' }}>
              Verified Proctoring Checkpoints ({printingSubmission.scores.integrity.snapshots.length})
            </h3>
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
              {printingSubmission.scores.integrity.snapshots.map((snap, snapIdx) => (
                <div key={snapIdx} style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px', padding: '6px', textAlign: 'center' }}>
                  <img
                    src={snap.thumbnail}
                    alt={`Checkpoint ${snapIdx + 1}`}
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

        {/* Question by question section */}
        <div style={{ marginBottom: '24px' }}>
          <h3 style={{ fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.5px', color: '#38bdf8', margin: '0 0 14px' }}>
            Question Performance & Topic Mastery
          </h3>
          {Array.isArray(printingSubmission.scores?.breakdown) && printingSubmission.scores.breakdown.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {printingSubmission.scores.breakdown.map((q, idx) => (
                <div
                  key={idx}
                  style={{
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    borderRadius: '10px',
                    padding: '14px 16px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                    <div style={{ fontWeight: '700', fontSize: '14px', color: '#fff' }}>
                      Question {q.questionIndex}: {q.question}
                    </div>
                    <div style={{ fontWeight: '800', fontSize: '14px', color: q.score >= 70 ? '#22c55e' : q.score >= 50 ? '#f59e0b' : '#ef4444' }}>
                      {q.score} / 100
                    </div>
                  </div>

                  {((Array.isArray(q.coveredTopics) && q.coveredTopics.length > 0) || (Array.isArray(q.missedTopics) && q.missedTopics.length > 0)) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', margin: '8px 0 10px' }}>
                      {q.coveredTopics?.map((t, tI) => (
                        <span key={`p-cov-${tI}`} style={{ fontSize: '11px', color: '#86efac', background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.25)', padding: '2px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <CheckCircle2 size={10} /> {t}
                        </span>
                      ))}
                      {q.missedTopics?.map((t, tI) => (
                        <span key={`p-mis-${tI}`} style={{ fontSize: '11px', color: '#fca5a5', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)', padding: '2px 8px', borderRadius: '6px', display: 'inline-flex', alignItems: 'center', gap: '3px' }}>
                          <XCircle size={10} /> {t}
                        </span>
                      ))}
                    </div>
                  )}

                  <div style={{ fontSize: '12px', lineHeight: '1.5', color: '#cbd5e1', background: 'rgba(0,0,0,0.25)', padding: '10px 12px', borderRadius: '8px' }}>
                    {q.answer}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ fontSize: '13px', color: 'rgba(255,255,255,0.5)', padding: '16px 0' }}>
              No per-question breakdown recorded.
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '16px', display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: 'rgba(255,255,255,0.4)' }}>
          <span>Generated by PrepLoop Enterprise Evaluation Engine</span>
          <span>Confidential Assessment Document</span>
        </div>
      </div>
    </div>
  );
}
