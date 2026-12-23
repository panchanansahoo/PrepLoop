import {
  ChevronDown,
  ChevronUp,
  Eye,
  FileUp,
  Loader2,
  Plus,
  Send,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { QUESTION_SET_TEMPLATES } from '../../../data/questionSetTemplates.js';

export function QuestionSetFormModal({
  editingSet,
  setForm,
  setSetForm,
  loading,
  candidateEmailsCount,
  testingWebhook,
  showBulkUpload,
  setShowBulkUpload,
  bulkCsvText,
  setBulkCsvText,
  bulkError,
  setBulkError,
  csvPreview,
  showSetPreview,
  setShowSetPreview,
  handleSaveQuestionSet,
  handleLoadTemplate,
  handleTestWebhook,
  openAiGenModal,
  handleAddQuestion,
  handleFileUpload,
  handleApplyBulkAppend,
  handleApplyBulkReplace,
  moveQuestion,
  handleRemoveQuestion,
  handleQuestionChange,
  onClose,
}) {
  return (
    <div className="admin-modal-overlay" onClick={() => onClose()}>
      <div className="admin-modal" style={{ maxWidth: '780px', maxHeight: '90vh' }} onClick={e => e.stopPropagation()}>
        <div className="admin-modal-header">
          <h2>{editingSet ? 'Edit Question Set' : 'Create Custom Question Set'}</h2>
          <button className="admin-modal-close" onClick={() => onClose()}>
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSaveQuestionSet} className="admin-job-form" style={{ padding: '20px 24px 24px' }}>
          {/* 1-Click Load Template Presets */}
          <div style={{
            background: 'rgba(99,102,241,0.08)',
            border: '1px solid rgba(99,102,241,0.22)',
            borderRadius: '10px',
            padding: '10px 14px',
            marginBottom: '18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            flexWrap: 'wrap'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: '700', color: '#c7d2fe', display: 'flex', alignItems: 'center', gap: '6px' }}>
                ⚡ 1-Click Templates:
              </span>
              <span style={{ fontSize: '12px', color: 'rgba(255,255,255,0.6)' }}>
                Industry-standard presets
              </span>
            </div>
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              {QUESTION_SET_TEMPLATES.map(tpl => (
                <button
                  key={tpl.id}
                  type="button"
                  className="admin-btn-sm"
                  onClick={() => handleLoadTemplate(tpl.id)}
                  style={{
                    fontSize: '11px',
                    padding: '5px 11px',
                    background: 'rgba(255,255,255,0.07)',
                    color: '#e0e7ff',
                    border: '1px solid rgba(255,255,255,0.18)',
                    borderRadius: '6px',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  title={`Load ${tpl.title} (${tpl.questions.length} questions)`}
                >
                  {tpl.id === 'frontend-react' && '⚛️ React Frontend'}
                  {tpl.id === 'backend-nodejs' && '🟢 Node.js Backend'}
                  {tpl.id === 'system-design' && '📐 System Design'}
                  {tpl.id === 'behavioral-star' && '🤝 Behavioral STAR'}
                </button>
              ))}
            </div>
          </div>

          <div className="form-row">
            <div className="form-group" style={{ flex: 2 }}>
              <label>Title *</label>
              <input
                type="text"
                required
                value={setForm.title}
                onChange={e => setSetForm({ ...setForm, title: e.target.value })}
                placeholder="e.g. Senior Frontend React Assessment"
              />
            </div>
            <div className="form-group" style={{ flex: 1 }}>
              <label>Interview Type</label>
              <select
                className="admin-select"
                value={setForm.interviewType}
                onChange={e => setSetForm({ ...setForm, interviewType: e.target.value })}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="technical" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Technical</option>
                <option value="behavioral" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Behavioral</option>
                <option value="system-design" style={{ backgroundColor: '#161822', color: '#ffffff' }}>System Design</option>
                <option value="coding" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Coding / DSA</option>
                <option value="hr" style={{ backgroundColor: '#161822', color: '#ffffff' }}>HR</option>
              </select>
            </div>
          </div>

          <div className="form-group">
            <label>Description / Candidate Overview</label>
            <textarea
              rows={2}
              value={setForm.description}
              onChange={e => setSetForm({ ...setForm, description: e.target.value })}
              placeholder="Short description displayed on the interview lobby..."
            />
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>Target Company (optional)</label>
              <input
                type="text"
                value={setForm.companyName}
                onChange={e => setSetForm({ ...setForm, companyName: e.target.value })}
                placeholder="e.g. Google, Amazon, PrepLoop"
              />
            </div>
            <div className="form-group">
              <label>Target Role (optional)</label>
              <input
                type="text"
                value={setForm.roleName}
                onChange={e => setSetForm({ ...setForm, roleName: e.target.value })}
                placeholder="e.g. Full Stack Developer"
              />
            </div>
            <div className="form-group">
              <label>Difficulty</label>
              <select
                className="admin-select"
                value={setForm.difficulty}
                onChange={e => setSetForm({ ...setForm, difficulty: e.target.value })}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="easy" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Easy</option>
                <option value="medium" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Medium</option>
                <option value="hard" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Hard</option>
              </select>
            </div>
          </div>

          <div className="form-row" style={{ alignItems: 'center' }}>
            <div className="form-group checkbox-group" style={{ margin: 0 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={setForm.requiresLogin}
                  onChange={e => setSetForm({ ...setForm, requiresLogin: e.target.checked })}
                />
                <span>Require candidate sign-in (otherwise anyone with this unlisted link can join)</span>
              </label>
            </div>
          </div>

          {/* Fixed Schedule & Session Window */}
          <div className="form-row" style={{ background: 'rgba(56,189,248,0.05)', border: '1px solid rgba(56,189,248,0.2)', borderRadius: '10px', padding: '12px 14px', margin: '8px 0 16px', gap: '16px' }}>
            <div className="form-group" style={{ flex: 1.5, margin: 0 }}>
              <label style={{ color: '#38bdf8', fontWeight: '700', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                🗓️ Fixed Schedule Time (optional)
              </label>
              <input
                type="datetime-local"
                value={setForm.scheduledAt}
                onChange={e => setSetForm({ ...setForm, scheduledAt: e.target.value })}
              />
              <span style={{ color: 'rgba(255,255,255,.5)', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                Locks interview until this scheduled time. Candidates see a waiting room countdown until unlocked.
              </span>
            </div>
            <div className="form-group" style={{ flex: 1, margin: 0 }}>
              <label style={{ color: '#38bdf8', fontWeight: '700', fontSize: '13px' }}>
                Fixed Session Duration
              </label>
              <select
                className="admin-select"
                value={setForm.scheduledDurationMinutes}
                onChange={e => setSetForm({ ...setForm, scheduledDurationMinutes: Number(e.target.value) || 45 })}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="15" style={{ backgroundColor: '#161822', color: '#ffffff' }}>15 minutes</option>
                <option value="30" style={{ backgroundColor: '#161822', color: '#ffffff' }}>30 minutes</option>
                <option value="45" style={{ backgroundColor: '#161822', color: '#ffffff' }}>45 minutes (Standard)</option>
                <option value="60" style={{ backgroundColor: '#161822', color: '#ffffff' }}>60 minutes (1 hour)</option>
                <option value="90" style={{ backgroundColor: '#161822', color: '#ffffff' }}>90 minutes</option>
                <option value="120" style={{ backgroundColor: '#161822', color: '#ffffff' }}>120 minutes (2 hours)</option>
              </select>
              <span style={{ color: 'rgba(255,255,255,.5)', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                Scheduled interview window length.
              </span>
            </div>
            <div className="form-group" style={{ width: '140px', margin: 0 }}>
              <label style={{ color: '#22c55e', fontWeight: '700', fontSize: '13px' }}>
                Pass Threshold %
              </label>
              <input
                type="number"
                min="30"
                max="100"
                value={setForm.passingScore ?? 70}
                onChange={e => setSetForm({ ...setForm, passingScore: Math.min(100, Math.max(30, Number(e.target.value) || 70)) })}
                style={{ width: '100%' }}
              />
              <span style={{ color: 'rgba(255,255,255,.5)', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                Auto-qualify target.
              </span>
            </div>
          </div>

          <div className="form-row">
            <div className="form-group">
              <label>{editingSet?.has_passcode ? 'Change passcode (optional)' : 'Passcode (optional)'}</label>
              <input
                type="password"
                autoComplete="new-password"
                minLength={4}
                maxLength={64}
                value={setForm.passcode}
                onChange={e => setSetForm({ ...setForm, passcode: e.target.value, clearPasscode: false })}
                placeholder={editingSet?.has_passcode ? 'Leave blank to keep current passcode' : '4–64 characters'}
              />
              {editingSet?.has_passcode && (
                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', marginTop: '8px', fontSize: '12px' }}>
                  <input type="checkbox" checked={setForm.clearPasscode} onChange={e => setSetForm({ ...setForm, clearPasscode: e.target.checked, passcode: '' })} />
                  Remove existing passcode
                </label>
              )}
            </div>
            <div className="form-group">
              <label>Link expiry (optional)</label>
              <input
                type="datetime-local"
                value={setForm.expiresAt}
                onChange={e => setSetForm({ ...setForm, expiresAt: e.target.value })}
              />
              <span style={{ color: 'rgba(255,255,255,.45)', fontSize: '11px' }}>The link stops accepting new interview attempts after this time.</span>
            </div>
            <div className="form-group">
              <label>Maximum attempts (optional)</label>
              <input
                type="number"
                min="1"
                max="5000"
                step="1"
                value={setForm.maxAttempts}
                onChange={e => setSetForm({ ...setForm, maxAttempts: e.target.value })}
                placeholder="Unlimited"
              />
              <span style={{ color: 'rgba(255,255,255,.45)', fontSize: '11px' }}>Limits how many interview sessions can be started.</span>
            </div>
          </div>

          <div className="form-group">
            <label>Invitee Email Allowlist (optional, comma-separated)</label>
            <input
              type="text"
              value={setForm.allowedEmails}
              onChange={e => setSetForm({ ...setForm, allowedEmails: e.target.value })}
              placeholder="e.g. candidate1@company.com, candidate2@company.com"
            />
            <span style={{ color: 'rgba(255,255,255,.45)', fontSize: '11px', display: 'block', marginBottom: '10px' }}>
              Restricts access strictly to these email addresses. Leave blank for unlisted open access.
            </span>

            <div style={{
              background: 'rgba(255, 255, 255, 0.02)',
              border: '1px solid rgba(255, 255, 255, 0.07)',
              borderRadius: '10px',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '9px', cursor: 'pointer', fontSize: '13px', fontWeight: '600', color: '#f1f5f9', userSelect: 'none' }}>
                <input
                  type="checkbox"
                  checked={Boolean(setForm.autoDispatchInvites)}
                  onChange={e => setSetForm({ ...setForm, autoDispatchInvites: e.target.checked })}
                  style={{ cursor: 'pointer', width: '16px', height: '16px', accentColor: '#6366f1' }}
                />
                <span>Automatically send invitation emails to candidate allowlist upon saving</span>
              </label>

              {candidateEmailsCount > 0 && (
                <div
                  className="candidate-invite-callout"
                  style={{
                    padding: '10px 14px',
                    borderRadius: '8px',
                    background: setForm.autoDispatchInvites ? 'rgba(99, 102, 241, 0.12)' : 'rgba(255, 255, 255, 0.04)',
                    border: setForm.autoDispatchInvites ? '1px solid rgba(99, 102, 241, 0.3)' : '1px solid rgba(255, 255, 255, 0.08)',
                    fontSize: '12px',
                    lineHeight: '1.5',
                    color: setForm.autoDispatchInvites ? '#a5b4fc' : 'rgba(255, 255, 255, 0.6)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <span>📨 {candidateEmailsCount} candidate(s) will automatically receive personalized join links and calendar invites.</span>
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <label style={{ fontSize: '12px', fontWeight: '600', color: '#cbd5e1' }}>
                  Custom invitation message for candidates
                </label>
                <textarea
                  rows={2}
                  value={setForm.customInviteMessage || ''}
                  onChange={e => setSetForm({ ...setForm, customInviteMessage: e.target.value })}
                  placeholder="Add an optional custom invitation message for candidates (e.g. Please join this assessment for our engineering team)..."
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    fontSize: '13px',
                    borderRadius: '8px',
                    border: '1px solid rgba(255, 255, 255, 0.12)',
                    background: 'rgba(255, 255, 255, 0.04)',
                    color: '#fff',
                    resize: 'vertical',
                    fontFamily: 'inherit',
                    boxSizing: 'border-box'
                  }}
                />
              </div>
            </div>
          </div>

          <div className="form-group">
            <label>Custom Instructions for Candidate (shown in lobby)</label>
            <input
              type="text"
              value={setForm.customInstructions}
              onChange={e => setSetForm({ ...setForm, customInstructions: e.target.value })}
              placeholder="e.g. Please speak clearly and outline trade-offs for each architectural choice."
            />
          </div>

          {/* ─── Webhook & Probing Settings ─── */}
          <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '10px', padding: '14px', margin: '16px 0' }}>
            <div style={{ fontSize: '12px', fontWeight: '800', textTransform: 'uppercase', color: '#38bdf8', letterSpacing: '0.5px', marginBottom: '10px' }}>
              ⚡ Integrations & Adaptive Probing
            </div>

            <div className="form-row">
              <div className="form-group" style={{ flex: 2 }}>
                <label>Candidate Submission Webhook URL (Slack/Teams/ATS)</label>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="url"
                    value={setForm.webhookUrl}
                    onChange={e => setSetForm({ ...setForm, webhookUrl: e.target.value })}
                    placeholder="https://hooks.slack.com/services/... or https://api.yourats.com/webhook"
                    style={{ flex: 1 }}
                  />
                  <button
                    type="button"
                    className="admin-btn-secondary"
                    onClick={handleTestWebhook}
                    disabled={testingWebhook || !setForm.webhookUrl}
                    style={{ whiteSpace: 'nowrap', padding: '6px 14px', fontSize: '12px' }}
                  >
                    {testingWebhook ? <Loader2 size={13} className="spin" /> : <Send size={13} />}
                    {testingWebhook ? ' Testing...' : ' Test Ping'}
                  </button>
                </div>
                <span style={{ color: 'rgba(255,255,255,.45)', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                  Receives JSON payload with candidate score, integrity rating, decision, and breakdown upon completion.
                </span>
              </div>

              <div className="form-group" style={{ flex: 1 }}>
                <label>Webhook Secret Key (optional)</label>
                <input
                  type="password"
                  value={setForm.webhookSecret}
                  onChange={e => setSetForm({ ...setForm, webhookSecret: e.target.value })}
                  placeholder="HMAC-SHA256 Secret"
                />
                <span style={{ color: 'rgba(255,255,255,.45)', fontSize: '11px', display: 'block', marginTop: '4px' }}>
                  Passed in X-PrepLoop-Signature header.
                </span>
              </div>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '10px', cursor: 'pointer', padding: '8px 12px', background: setForm.probingMode ? 'rgba(56,189,248,0.08)' : 'rgba(255,255,255,0.02)', borderRadius: '8px', border: setForm.probingMode ? '1px solid rgba(56,189,248,0.25)' : '1px solid rgba(255,255,255,0.06)' }}>
              <input
                type="checkbox"
                checked={setForm.probingMode}
                onChange={e => setSetForm({ ...setForm, probingMode: e.target.checked })}
                style={{ cursor: 'pointer', width: '16px', height: '16px' }}
              />
              <div>
                <div style={{ fontSize: '13px', fontWeight: '700', color: setForm.probingMode ? '#38bdf8' : '#e2e8f0' }}>
                  🧠 Adaptive AI Probing Mode
                </div>
                <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)', marginTop: '2px' }}>
                  When enabled, if the candidate gives a brief answer or misses expected topics, the AI interviewer dynamically asks 1 sharp follow-up question on that topic before advancing.
                </div>
              </div>
            </label>
          </div>

          {/* ─── Questions Builder ─── */}
          <div style={{ marginTop: '20px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '18px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div>
                <h3 style={{ fontSize: '15px', fontWeight: '700', color: '#fff', margin: 0 }}>
                  Questions ({setForm.questions.length})
                </h3>
                <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', margin: 0 }}>
                  Candidates will be asked these exact questions sequentially.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="admin-btn-sm"
                  onClick={openAiGenModal}
                  style={{ background: 'rgba(168,85,247,0.14)', color: '#d8b4fe', border: '1px solid rgba(168,85,247,0.3)', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Sparkles size={14} /> AI from JD
                </button>
                <button
                  type="button"
                  className="admin-btn-sm"
                  onClick={() => setShowBulkUpload(!showBulkUpload)}
                  style={{ background: 'rgba(99,102,241,0.12)', color: '#a5b4fc', border: '1px solid rgba(99,102,241,0.25)', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <UploadCloud size={14} />
                  {showBulkUpload ? 'Hide Bulk Import' : 'Bulk Import (CSV/JSON)'}
                </button>
                <button
                  type="button"
                  className="admin-btn-sm"
                  onClick={() => setShowSetPreview(value => !value)}
                  style={{ background: 'rgba(59,130,246,0.12)', color: '#93c5fd', border: '1px solid rgba(59,130,246,0.25)', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Eye size={14} /> {showSetPreview ? 'Hide Preview' : 'Preview Interview'}
                </button>
                <button
                  type="button"
                  className="admin-btn-sm"
                  onClick={handleAddQuestion}
                  style={{ background: 'rgba(34,197,94,0.12)', color: '#86efac', border: '1px solid rgba(34,197,94,0.25)', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <Plus size={14} /> Add Question
                </button>
              </div>
            </div>

            {/* Bulk upload area with inline preview table validator */}
            {showBulkUpload && (
              <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px dashed rgba(99,102,241,0.4)', borderRadius: '12px', padding: '16px', marginBottom: '18px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '13px', fontWeight: '700', color: '#a5b4fc', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    <FileUp size={15} /> Upload CSV or JSON Questions
                  </span>
                  <input
                    type="file"
                    accept=".csv,.json,.txt"
                    onChange={handleFileUpload}
                    style={{ fontSize: '12px', color: 'rgba(255,255,255,0.7)' }}
                  />
                </div>
                <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', margin: '0 0 10px' }}>
                  Format: <code>question, context, expected_topics, time_limit</code> or JSON array. Table validates and estimates duration automatically.
                </p>
                <textarea
                  rows={3}
                  value={bulkCsvText}
                  onChange={e => setBulkCsvText(e.target.value)}
                  placeholder={`What is virtualization?, Cloud computing context, VMs containers hardware, 60\nHow does Docker handle networking?, Docker network drivers, bridge host overlay, 90`}
                  style={{ width: '100%', fontSize: '12px', fontFamily: 'monospace', marginBottom: '10px' }}
                />
                {bulkError && (
                  <div style={{ color: '#fca5a5', fontSize: '12px', marginBottom: '10px' }}>
                    {bulkError}
                  </div>
                )}

                {/* Inline Validator Metrics Summary Bar */}
                {csvPreview.rows.length > 0 && (
                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    background: 'rgba(15,23,42,0.6)',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '8px',
                    padding: '10px 14px',
                    marginBottom: '12px',
                    flexWrap: 'wrap'
                  }}>
                    <div style={{ fontSize: '12px', color: '#e2e8f0' }}>
                      <strong>Questions:</strong> <span style={{ color: '#38bdf8' }}>{csvPreview.stats.total} total</span> ({csvPreview.stats.valid} valid)
                    </div>
                    <div style={{ fontSize: '12px', color: '#e2e8f0' }}>
                      <strong>Est. Duration:</strong> <span style={{ color: '#4ade80' }}>⏱️ {csvPreview.stats.estimatedDuration}</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#e2e8f0' }}>
                      <strong>Warnings:</strong> {csvPreview.stats.warningsCount > 0 ? (
                        <span style={{ color: '#fbbf24' }}>⚠️ {csvPreview.stats.warningsCount} warning{csvPreview.stats.warningsCount > 1 ? 's' : ''}</span>
                      ) : (
                        <span style={{ color: '#4ade80' }}>✓ 0 warnings (Clean)</span>
                      )}
                    </div>
                  </div>
                )}

                {/* Inline Preview Table */}
                {csvPreview.rows.length > 0 && (
                  <div style={{ maxHeight: '200px', overflowY: 'auto', marginBottom: '12px', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '8px' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '11px', textAlign: 'left' }}>
                      <thead>
                        <tr style={{ background: 'rgba(255,255,255,0.05)', color: 'rgba(255,255,255,0.7)', borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
                          <th style={{ padding: '6px 8px', width: '32px' }}>#</th>
                          <th style={{ padding: '6px 8px' }}>Question Text</th>
                          <th style={{ padding: '6px 8px' }}>Context / Hint</th>
                          <th style={{ padding: '6px 8px' }}>Expected Topics</th>
                          <th style={{ padding: '6px 8px', width: '60px' }}>Time</th>
                          <th style={{ padding: '6px 8px', width: '140px' }}>Validation Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {csvPreview.rows.map(row => (
                          <tr key={row.index} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: row.isValid ? 'transparent' : 'rgba(239,68,68,0.05)' }}>
                            <td style={{ padding: '6px 8px', color: 'rgba(255,255,255,0.5)' }}>{row.index}</td>
                            <td style={{ padding: '6px 8px', color: row.isValid ? '#e2e8f0' : '#f87171', fontWeight: 500, maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.question || '<Empty Question>'}
                            </td>
                            <td style={{ padding: '6px 8px', color: 'rgba(255,255,255,0.5)', maxWidth: '140px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.context || '—'}
                            </td>
                            <td style={{ padding: '6px 8px', color: 'rgba(255,255,255,0.6)', maxWidth: '160px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {row.expectedTopics || '—'}
                            </td>
                            <td style={{ padding: '6px 8px', color: '#93c5fd' }}>
                              {row.timeLimit}s
                            </td>
                            <td style={{ padding: '6px 8px' }}>
                              {!row.isValid ? (
                                <span style={{ color: '#ef4444', fontSize: '10px' }}>❌ Missing text</span>
                              ) : row.warnings.length > 0 ? (
                                <span style={{ color: '#f59e0b', fontSize: '10px' }} title={row.warnings.join(', ')}>
                                  ⚠️ {row.warnings[0]}
                                </span>
                              ) : (
                                <span style={{ color: '#10b981', fontSize: '10px' }}>✓ Valid</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Action buttons */}
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="admin-btn-primary"
                    onClick={handleApplyBulkAppend}
                    disabled={csvPreview.stats.valid === 0}
                    style={{ padding: '6px 14px', fontSize: '12px' }}
                  >
                    Append {csvPreview.stats.valid > 0 ? `${csvPreview.stats.valid} ` : ''}Questions
                  </button>
                  <button
                    type="button"
                    className="admin-btn-secondary"
                    onClick={handleApplyBulkReplace}
                    disabled={csvPreview.stats.valid === 0}
                    style={{ padding: '6px 14px', fontSize: '12px' }}
                  >
                    Replace All with {csvPreview.stats.valid > 0 ? `${csvPreview.stats.valid} ` : ''}Questions
                  </button>
                  {bulkCsvText && (
                    <button
                      type="button"
                      className="admin-btn-secondary"
                      onClick={() => { setBulkCsvText(''); setBulkError(''); }}
                      style={{ padding: '6px 12px', fontSize: '12px' }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Question items */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '380px', overflowY: 'auto', paddingRight: '4px' }}>
              {setForm.questions.map((q, idx) => (
                <div
                  key={idx}
                  style={{
                    background: 'rgba(255,255,255,0.02)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    borderRadius: '10px',
                    padding: '14px',
                    position: 'relative',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
                    <span style={{ fontSize: '12px', fontWeight: '700', color: '#818cf8', background: 'rgba(129,140,248,0.1)', padding: '2px 8px', borderRadius: '4px' }}>
                      Question #{idx + 1}
                    </span>
                    {setForm.questions.length > 1 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                        <button type="button" onClick={() => moveQuestion(idx, -1)} disabled={idx === 0} aria-label={`Move question ${idx + 1} up`} title="Move question up" style={{ background: 'none', border: 'none', color: '#a5b4fc', cursor: idx === 0 ? 'not-allowed' : 'pointer', opacity: idx === 0 ? 0.35 : 0.8 }}>
                          <ChevronUp size={15} />
                        </button>
                        <button type="button" onClick={() => moveQuestion(idx, 1)} disabled={idx === setForm.questions.length - 1} aria-label={`Move question ${idx + 1} down`} title="Move question down" style={{ background: 'none', border: 'none', color: '#a5b4fc', cursor: idx === setForm.questions.length - 1 ? 'not-allowed' : 'pointer', opacity: idx === setForm.questions.length - 1 ? 0.35 : 0.8 }}>
                          <ChevronDown size={15} />
                        </button>
                        <button type="button" onClick={() => handleRemoveQuestion(idx)} aria-label={`Remove question ${idx + 1}`} title="Remove question" style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', opacity: 0.7 }}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="form-group" style={{ marginBottom: '8px' }}>
                    <label style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>Question Text *</label>
                    <textarea
                      rows={2}
                      required
                      value={q.question}
                      onChange={e => handleQuestionChange(idx, 'question', e.target.value)}
                      placeholder="e.g. Explain how event loops work in Node.js."
                    />
                  </div>

                  <div className="form-row" style={{ marginBottom: 0 }}>
                    <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                      <label style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>Context / Hint (optional)</label>
                      <input
                        type="text"
                        value={q.context}
                        onChange={e => handleQuestionChange(idx, 'context', e.target.value)}
                        placeholder="e.g. Mention libuv, timers, microtask queue"
                      />
                    </div>
                    <div className="form-group" style={{ flex: 1, marginBottom: 0 }}>
                      <label style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>Expected Topics</label>
                      <input
                        type="text"
                        value={q.expectedTopics}
                        onChange={e => handleQuestionChange(idx, 'expectedTopics', e.target.value)}
                        placeholder="e.g. Call stack, Macro tasks, Promises"
                      />
                    </div>
                    <div className="form-group" style={{ width: '100px', marginBottom: 0 }}>
                      <label style={{ fontSize: '11px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>Time (s)</label>
                      <input
                        type="number"
                        min="15"
                        max="300"
                        value={q.timeLimit}
                        onChange={e => handleQuestionChange(idx, 'timeLimit', e.target.value)}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {showSetPreview && (
              <section aria-label="Interview preview" style={{ marginTop: '16px', padding: '16px', border: '1px solid rgba(129,140,248,0.3)', borderRadius: '12px', background: 'rgba(99,102,241,0.06)' }}>
                <h4 style={{ color: '#fff', margin: '0 0 4px', fontSize: '14px' }}>{setForm.title || 'Untitled interview'} · Candidate preview</h4>
                <p style={{ color: 'rgba(255,255,255,0.56)', fontSize: '12px', margin: '0 0 12px' }}>
                  {setForm.description || 'This is the fixed question order candidates will receive.'}
                </p>
                <ol style={{ margin: 0, paddingLeft: '22px', display: 'grid', gap: '10px' }}>
                  {setForm.questions.filter(q => q.question.trim()).map((q, idx) => (
                    <li key={`${idx}-${q.question}`} style={{ color: '#e4e4e7', paddingLeft: '4px' }}>
                      <div style={{ fontWeight: 650 }}>{q.question}</div>
                      {q.context?.trim() && <div style={{ color: 'rgba(255,255,255,0.5)', fontSize: '12px', marginTop: '3px' }}>Context: {q.context}</div>}
                      <div style={{ color: 'rgba(255,255,255,0.45)', fontSize: '11px', marginTop: '3px' }}>{Number(q.timeLimit) || 60} seconds</div>
                    </li>
                  ))}
                </ol>
                {setForm.questions.every(q => !q.question.trim()) && <span style={{ color: '#fca5a5', fontSize: '12px' }}>Add a question to preview the interview.</span>}
              </section>
            )}
          </div>

          <div className="admin-modal-actions" style={{ marginTop: '24px' }}>
            <button type="button" className="admin-btn-secondary" onClick={() => onClose()}>
              Cancel
            </button>
            <button type="submit" className="admin-btn-primary" disabled={loading}>
              {loading ? 'Saving...' : (editingSet ? 'Update Question Set' : 'Create Question Set')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
