import { Loader2, Sparkles, X } from 'lucide-react';

export function JobDescriptionAiModal({
  aiGenerating,
  aiGenError,
  aiJdText,
  setAiJdText,
  aiRoleTitle,
  setAiRoleTitle,
  aiInterviewType,
  setAiInterviewType,
  aiDifficulty,
  setAiDifficulty,
  aiQuestionCount,
  setAiQuestionCount,
  handleGenerateFromJd,
  onClose,
}) {
  return (
    <div className="admin-modal-overlay" onClick={() => !aiGenerating && onClose()}>
      <div className="admin-modal" style={{ maxWidth: '680px', maxHeight: '90vh' }} onClick={e => e.stopPropagation()}>
        <div className="admin-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)', borderRadius: '8px', padding: '6px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Sparkles size={18} color="#fff" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: '18px' }}>Generate Assessment with AI</h2>
              <p style={{ margin: 0, fontSize: '12px', color: 'rgba(255,255,255,0.5)' }}>
                Paste a Job Description to extract competencies and generate tailored questions.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="admin-modal-close"
            onClick={() => !aiGenerating && onClose()}
            disabled={aiGenerating}
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleGenerateFromJd} style={{ padding: '20px 24px 24px' }}>
          {aiGenError && (
            <div style={{ background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', color: '#fca5a5', fontSize: '13px' }}>
              {aiGenError}
            </div>
          )}

          <div className="form-group" style={{ marginBottom: '14px' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Job Description *</span>
              <span style={{ color: 'rgba(255,255,255,0.4)', fontSize: '11px' }}>Paste requirements or role summary</span>
            </label>
            <textarea
              rows={6}
              required
              value={aiJdText}
              onChange={e => setAiJdText(e.target.value)}
              placeholder={`e.g.\nRole: Senior Full Stack Engineer (React + Node)\nResponsibilities:\n- Build scalable frontend microfrontends in React and TypeScript\n- Architect robust REST and GraphQL APIs in Node.js\n- Optimize PostgreSQL queries and Redis caching layer\n- Maintain CI/CD pipelines and Kubernetes workloads\nRequirements:\n- 5+ years experience in React, TypeScript, Node.js\n- Strong understanding of event loops, distributed caching, and ACID transactions`}
              style={{ width: '100%', fontSize: '12px', fontFamily: 'monospace' }}
            />
          </div>

          <div className="form-row" style={{ display: 'flex', gap: '12px', marginBottom: '14px' }}>
            <div className="form-group" style={{ flex: 1.5, marginBottom: 0 }}>
              <label>Target Role Title (optional)</label>
              <input
                type="text"
                value={aiRoleTitle}
                onChange={e => setAiRoleTitle(e.target.value)}
                placeholder="e.g. Senior Frontend Engineer (or auto-infer)"
              />
            </div>

            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
              <label>Interview Type</label>
              <select
                className="admin-select"
                value={aiInterviewType}
                onChange={e => setAiInterviewType(e.target.value)}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="technical" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Technical</option>
                <option value="system-design" style={{ backgroundColor: '#161822', color: '#ffffff' }}>System Design</option>
                <option value="behavioral" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Behavioral (STAR)</option>
                <option value="coding" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Coding & Algorithms</option>
              </select>
            </div>
          </div>

          <div className="form-row" style={{ display: 'flex', gap: '12px', marginBottom: '20px' }}>
            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
              <label>Target Difficulty</label>
              <select
                className="admin-select"
                value={aiDifficulty}
                onChange={e => setAiDifficulty(e.target.value)}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="easy" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Easy</option>
                <option value="medium" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Medium</option>
                <option value="hard" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Hard</option>
              </select>
            </div>

            <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
              <label>Question Count</label>
              <select
                className="admin-select"
                value={aiQuestionCount}
                onChange={e => setAiQuestionCount(Number(e.target.value))}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value={3} style={{ backgroundColor: '#161822', color: '#ffffff' }}>3 Questions (~6-9 mins)</option>
                <option value={5} style={{ backgroundColor: '#161822', color: '#ffffff' }}>5 Questions (~10-15 mins)</option>
                <option value={7} style={{ backgroundColor: '#161822', color: '#ffffff' }}>7 Questions (~15-20 mins)</option>
                <option value={10} style={{ backgroundColor: '#161822', color: '#ffffff' }}>10 Questions (~20-30 mins)</option>
              </select>
            </div>
          </div>

          <div className="admin-modal-actions" style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={onClose}
              disabled={aiGenerating}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn-primary"
              disabled={aiGenerating || !aiJdText.trim()}
              style={{
                background: 'linear-gradient(135deg, #6366f1 0%, #a855f7 100%)',
                borderColor: '#818cf8',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '8px 18px',
              }}
            >
              {aiGenerating ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Analyzing JD & Generating Questions...</span>
                </>
              ) : (
                <>
                  <Sparkles size={16} />
                  <span>Generate Assessment</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
