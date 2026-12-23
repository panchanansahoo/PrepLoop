import { Clock, Copy, ExternalLink, X } from 'lucide-react';

export function QuestionSetPreviewModal({ previewModalSet, handleCopyShareLink, onClose }) {
  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div className="admin-modal" style={{ maxWidth: '820px', maxHeight: '90vh' }} onClick={e => e.stopPropagation()}>
        <div className="admin-modal-header" style={{ borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
              <span style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.05em', color: '#818cf8', fontWeight: 700 }}>
                Interview Preview
              </span>
              <span className={`admin-badge admin-badge-${previewModalSet.interview_type || 'technical'}`} style={{ fontSize: '10px', padding: '1px 6px' }}>
                {previewModalSet.interview_type || 'Technical'}
              </span>
              <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', textTransform: 'capitalize' }}>
                • {previewModalSet.difficulty || 'medium'}
              </span>
            </div>
            <h2 style={{ margin: 0, fontSize: '20px', color: '#fff' }}>{previewModalSet.title}</h2>
            {previewModalSet.settings?.roleName && (
              <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#93c5fd' }}>
                Target Role: <strong>{previewModalSet.settings.roleName}</strong>
                {previewModalSet.settings.companyName ? ` at ${previewModalSet.settings.companyName}` : ''}
              </p>
            )}
          </div>
          <button className="admin-modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div style={{ padding: '20px 24px', overflowY: 'auto', maxHeight: 'calc(90vh - 160px)' }}>
          {/* Interview Metadata Card */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '12px',
            padding: '14px',
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.06)',
            borderRadius: '10px',
            marginBottom: '20px'
          }}>
            <div>
              <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', display: 'block' }}>Access Mode</span>
              <strong style={{ fontSize: '13px', color: previewModalSet.requires_login ? '#c4b5fd' : '#86efac' }}>
                {previewModalSet.requires_login ? 'Candidate Login Required' : 'Direct Link Only (Unlisted)'}
              </strong>
            </div>
            <div>
              <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', display: 'block' }}>Voice Orchestrator</span>
              <strong style={{ fontSize: '13px', color: '#67e8f9' }}>NVIDIA VoiceChat (Nemotron)</strong>
            </div>
            <div>
              <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', display: 'block' }}>Candidate Token</span>
              <code style={{ fontSize: '12px', color: '#fbbf24', background: 'rgba(251,191,36,0.1)', padding: '2px 6px', borderRadius: '4px', wordBreak: 'break-all' }}>
                {previewModalSet.share_code}
              </code>
            </div>
            <div>
              <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', display: 'block' }}>Total Fixed Questions</span>
              <strong style={{ fontSize: '13px', color: '#fff' }}>
                {Array.isArray(previewModalSet.questions) ? previewModalSet.questions.length : 0} Questions
              </strong>
            </div>
          </div>

          {previewModalSet.settings?.customInstructions && (
            <div style={{
              padding: '12px 14px',
              borderRadius: '8px',
              background: 'rgba(99,102,241,0.07)',
              border: '1px solid rgba(99,102,241,0.2)',
              marginBottom: '20px'
            }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: '#a5b4fc', marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Interviewer Instructions
              </div>
              <div style={{ fontSize: '13px', color: '#e0e7ff', lineHeight: 1.5 }}>
                {previewModalSet.settings.customInstructions}
              </div>
            </div>
          )}

          {/* Ordered Question Sequence */}
          <div>
            <h3 style={{ fontSize: '14px', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'rgba(255,255,255,0.6)', margin: '0 0 12px' }}>
              Fixed Question Sequence (App Enforced)
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {Array.isArray(previewModalSet.questions) && previewModalSet.questions.map((q, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '14px 16px',
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    borderRadius: '10px'
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 700, color: '#818cf8' }}>
                      Question {idx + 1} of {previewModalSet.questions.length}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: 'rgba(255,255,255,0.45)' }}>
                      <Clock size={12} />
                      <span>{q.timeLimit || 60}s time limit</span>
                    </div>
                  </div>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: '#fff', marginBottom: '8px', lineHeight: 1.4 }}>
                    {q.question}
                  </div>
                  {q.context && (
                    <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)', background: 'rgba(255,255,255,0.03)', padding: '6px 10px', borderRadius: '6px', marginBottom: '6px' }}>
                      <strong style={{ color: 'rgba(255,255,255,0.7)' }}>Context:</strong> {q.context}
                    </div>
                  )}
                  {q.expectedTopics && (
                    <div style={{ fontSize: '11px', color: '#93c5fd' }}>
                      <strong style={{ color: '#bfdbfe' }}>Expected Topics:</strong> {q.expectedTopics}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="admin-modal-actions" style={{ borderTop: '1px solid rgba(255,255,255,0.08)', padding: '16px 24px' }}>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => handleCopyShareLink(previewModalSet.share_code)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Copy size={14} />
            <span>Copy Candidate Link</span>
          </button>
          <a
            href={`${window.location.origin}/app?token=${previewModalSet.share_code}`}
            target="_blank"
            rel="noopener noreferrer"
            className="admin-btn-primary"
            style={{ display: 'flex', alignItems: 'center', gap: '6px', textDecoration: 'none' }}
          >
            <ExternalLink size={14} />
            <span>Open Candidate Lobby</span>
          </a>
        </div>
      </div>
    </div>
  );
}
