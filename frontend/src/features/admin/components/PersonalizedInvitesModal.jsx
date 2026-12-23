import {
  Check,
  Clock,
  Copy,
  Download,
  FileUp,
  Loader2,
  Mail,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';

export function PersonalizedInvitesModal({
  activeSetForInvites,
  copiedIndividualLink,
  setCopiedIndividualLink,
  dispatchingInvites,
  dispatchResults,
  setDispatchResults,
  quickInviteInput,
  setQuickInviteInput,
  addingInvites,
  handleCsvInvitesUpload,
  handleQuickAddInvites,
  handleGenerateSingleUseLinks,
  handleDownloadAdminIcs,
  handleDispatchEmailInvites,
  scheduleTimer,
  setSuccess,
  onClose,
}) {
  return (
    <div className="admin-modal-overlay" onClick={() => onClose()}>
      <div
        className="admin-modal"
        style={{ maxWidth: '680px', width: '92%', background: '#0f172a', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '16px', padding: '28px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '16px', marginBottom: '20px' }}>
          <div>
            <div style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '1px', color: '#10b981', fontWeight: '800' }}>
              Candidate Link Dispatch
            </div>
            <h2 style={{ fontSize: '20px', fontWeight: '800', margin: '4px 0 0', color: '#fff' }}>
              Personalized Candidate Join Links
            </h2>
            <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.5)', marginTop: '4px' }}>
              {activeSetForInvites.title} · Share Code: <code>{activeSetForInvites.share_code}</code>
            </div>
          </div>
          <button className="admin-modal-close" onClick={() => onClose()}>
            <X size={20} />
          </button>
        </div>

        {/* Schedule details note */}
        {activeSetForInvites.scheduled_at && (
          <div style={{ background: 'rgba(56,189,248,0.08)', border: '1px solid rgba(56,189,248,0.25)', borderRadius: '10px', padding: '10px 14px', marginBottom: '16px', fontSize: '12px', color: '#7dd3fc', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Clock size={15} style={{ flexShrink: 0 }} />
            <span>
              Fixed Session: <strong>{new Date(activeSetForInvites.scheduled_at).toLocaleString()}</strong> ({activeSetForInvites.scheduled_duration_minutes || 45} mins). Candidate emails will be pre-filled and locked.
            </span>
          </div>
        )}

        {/* Quick Add Candidate Invites & CSV Import */}
        <div style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '10px', padding: '14px', marginBottom: '18px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
            <span style={{ fontSize: '12px', fontWeight: '700', color: '#e2e8f0' }}>
              Quick Add Candidate Email(s)
            </span>
            <label
              className="admin-btn-secondary"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', fontSize: '11px', cursor: 'pointer', background: 'rgba(56,189,248,0.1)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.25)', borderRadius: '6px' }}
              title="Upload CSV or TXT file containing candidate email addresses"
            >
              <FileUp size={12} />
              <span>Import CSV / TXT</span>
              <input
                type="file"
                accept=".csv,.txt"
                hidden
                onChange={handleCsvInvitesUpload}
              />
            </label>
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              type="text"
              placeholder="e.g. candidate@domain.com or comma-separated emails"
              value={quickInviteInput}
              onChange={(e) => setQuickInviteInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleQuickAddInvites(); } }}
              style={{ flex: 1, background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', padding: '8px 12px', color: '#fff', fontSize: '13px' }}
            />
            <button
              type="button"
              className="admin-btn-primary"
              onClick={handleQuickAddInvites}
              disabled={addingInvites || !quickInviteInput.trim()}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '8px 16px', flexShrink: 0 }}
            >
              {addingInvites ? <Loader2 size={13} className="spin" /> : <Plus size={13} />}
              <span>{addingInvites ? 'Adding...' : 'Add'}</span>
            </button>
          </div>
          <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', marginTop: '6px' }}>
            Adds authorized candidate emails immediately to this question set.
          </div>
        </div>

        {/* List of candidates from allowed_emails or fallback */}
        <div style={{ marginBottom: '20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '0 0 10px' }}>
            <h4 style={{ fontSize: '12px', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)', margin: 0 }}>
              Authorized Candidate Links ({activeSetForInvites.allowed_emails?.length || 0})
            </h4>
            {Array.isArray(activeSetForInvites.allowed_emails) && activeSetForInvites.allowed_emails.length > 0 && (
              <button
                type="button"
                onClick={handleGenerateSingleUseLinks}
                disabled={addingInvites}
                style={{
                  background: 'rgba(129,140,248,0.12)',
                  color: '#a5b4fc',
                  border: '1px solid rgba(129,140,248,0.25)',
                  borderRadius: '6px',
                  padding: '3px 8px',
                  fontSize: '11px',
                  fontWeight: '600',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                }}
                title="Generate unique single-use magic tokens (inv_<id>) for all candidates"
              >
                <Sparkles size={11} /> Generate Single-Use Magic Links
              </button>
            )}
          </div>

          {Array.isArray(activeSetForInvites.allowed_emails) && activeSetForInvites.allowed_emails.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: '300px', overflowY: 'auto' }}>
              {activeSetForInvites.allowed_emails.map((email, idx) => {
                const candidateInvites = activeSetForInvites.settings?.candidateInvites || {};
                const tokenEntry = Object.entries(candidateInvites).find(
                  ([, inv]) => inv?.email?.toLowerCase() === email.toLowerCase()
                );
                const singleUseToken = tokenEntry ? tokenEntry[0] : null;
                const inviteInfo = tokenEntry ? tokenEntry[1] : null;

                const candidateUrl = singleUseToken
                  ? `${typeof window !== 'undefined' ? window.location.origin : 'https://preploop.com'}/ai-interview?token=${singleUseToken}`
                  : `${typeof window !== 'undefined' ? window.location.origin : 'https://preploop.com'}/ai-interview?token=${activeSetForInvites.share_code}&email=${encodeURIComponent(email)}`;
                const isCopied = copiedIndividualLink === email;

                return (
                  <div
                    key={idx}
                    style={{
                      background: 'rgba(255,255,255,0.02)',
                      border: singleUseToken ? '1px solid rgba(129,140,248,0.2)' : '1px solid rgba(255,255,255,0.06)',
                      borderRadius: '8px',
                      padding: '10px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '13px', fontWeight: '700', color: '#fff' }}>
                          {email}
                        </span>
                        {singleUseToken ? (
                          inviteInfo?.status === 'completed' ? (
                            <span style={{ background: 'rgba(34,197,94,0.15)', color: '#86efac', border: '1px solid rgba(34,197,94,0.3)', padding: '2px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                              ✓ Submitted
                            </span>
                          ) : inviteInfo?.status === 'claimed' ? (
                            <span style={{ background: 'rgba(56,189,248,0.15)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.3)', padding: '2px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                              In Progress
                            </span>
                          ) : (
                            <span style={{ background: 'rgba(129,140,248,0.15)', color: '#a5b4fc', border: '1px solid rgba(129,140,248,0.3)', padding: '2px 6px', borderRadius: '4px', fontSize: '10px', fontWeight: '700' }}>
                              Single-Use Link
                            </span>
                          )
                        ) : (
                          <span style={{ background: 'rgba(255,255,255,0.06)', color: 'rgba(255,255,255,0.5)', padding: '2px 6px', borderRadius: '4px', fontSize: '10px' }}>
                            Allowlist Link
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '11px', color: singleUseToken ? '#a5b4fc' : 'rgba(255,255,255,0.4)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                        {candidateUrl}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(candidateUrl);
                        setCopiedIndividualLink(email);
                        scheduleTimer('copiedIndividualLink', () => setCopiedIndividualLink(null), 2500);
                      }}
                      style={{
                        background: isCopied ? 'rgba(34,197,94,0.15)' : 'rgba(99,102,241,0.15)',
                        color: isCopied ? '#86efac' : '#a5b4fc',
                        border: isCopied ? '1px solid rgba(34,197,94,0.3)' : '1px solid rgba(99,102,241,0.3)',
                        borderRadius: '6px',
                        padding: '6px 12px',
                        fontSize: '12px',
                        fontWeight: '600',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        flexShrink: 0,
                      }}
                    >
                      {isCopied ? <Check size={13} /> : <Copy size={13} />}
                      {isCopied ? 'Copied' : 'Copy Link'}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div style={{ padding: '20px', textAlign: 'center', background: 'rgba(255,255,255,0.02)', borderRadius: '10px', color: 'rgba(255,255,255,0.4)' }}>
              <p style={{ fontSize: '13px', margin: 0 }}>This question set does not have an email allowlist configured.</p>
              <p style={{ fontSize: '11px', margin: '4px 0 0' }}>Candidates can join directly using the general candidate token <code>{activeSetForInvites.share_code}</code>.</p>
            </div>
          )}

          {/* Email dispatch results summary banner */}
          {dispatchResults && (
            <div style={{ marginTop: '12px', padding: '10px 14px', borderRadius: '8px', background: dispatchResults.isSimulated ? 'rgba(234,179,8,0.1)' : 'rgba(34,197,94,0.1)', border: dispatchResults.isSimulated ? '1px solid rgba(234,179,8,0.25)' : '1px solid rgba(34,197,94,0.25)', fontSize: '12px', color: dispatchResults.isSimulated ? '#fde047' : '#86efac' }}>
              {dispatchResults.isSimulated ? (
                <div>ℹ️ <strong>Simulated Email Dispatch:</strong> Generated {dispatchResults.total} candidate invitations with calendar attachments (.ics). (Email service credentials not configured in environment).</div>
              ) : (
                <div>✓ <strong>Dispatched:</strong> {dispatchResults.sent} sent, {dispatchResults.failed} failed of {dispatchResults.total} candidate emails.</div>
              )}
            </div>
          )}
        </div>

        <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '16px', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
          <button
            type="button"
            className="admin-btn-secondary"
            onClick={() => {
              onClose();
              setDispatchResults(null);
            }}
          >
            Close
          </button>
          {activeSetForInvites.scheduled_at && (
            <button
              type="button"
              className="admin-btn-secondary"
              onClick={() => handleDownloadAdminIcs(activeSetForInvites)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(56,189,248,0.12)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.25)' }}
              title="Download .ICS calendar invitation file"
            >
              <Download size={14} /> Download .ICS
            </button>
          )}
          {Array.isArray(activeSetForInvites.allowed_emails) && activeSetForInvites.allowed_emails.length > 0 && (
            <>
              <button
                type="button"
                className="admin-btn-secondary"
                disabled={dispatchingInvites}
                onClick={handleDispatchEmailInvites}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: 'rgba(56,189,248,0.12)', color: '#38bdf8', border: '1px solid rgba(56,189,248,0.25)' }}
              >
                {dispatchingInvites ? <Loader2 size={14} className="spin" /> : <Mail size={14} />}
                {dispatchingInvites ? 'Sending Invites...' : 'Send Email Invites'}
              </button>
              <button
                type="button"
                className="admin-btn-primary"
                onClick={() => {
                  const candidateInvites = activeSetForInvites.settings?.candidateInvites || {};
                  const allLinksText = activeSetForInvites.allowed_emails.map(email => {
                    const tokenEntry = Object.entries(candidateInvites).find(
                      ([, inv]) => inv?.email?.toLowerCase() === email.toLowerCase()
                    );
                    const singleUseToken = tokenEntry ? tokenEntry[0] : null;
                    const url = singleUseToken
                      ? `${typeof window !== 'undefined' ? window.location.origin : 'https://preploop.com'}/ai-interview?token=${singleUseToken}`
                      : `${typeof window !== 'undefined' ? window.location.origin : 'https://preploop.com'}/ai-interview?token=${activeSetForInvites.share_code}&email=${encodeURIComponent(email)}`;
                    return `${email}: ${url}`;
                  }).join('\n');
                  navigator.clipboard.writeText(allLinksText);
                  setSuccess('All candidate join links copied to clipboard!');
                  scheduleTimer('closeInvitesModal', () => onClose(), 800);
                }}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <Copy size={14} /> Copy All Links
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
