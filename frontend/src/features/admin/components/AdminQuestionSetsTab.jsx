import {
  BarChart3,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trash2,
} from 'lucide-react';
import { Pagination } from './AdminPrimitives';

export function AdminQuestionSetsTab({
  questionSets,
  questionSetSearch,
  setQuestionSetSearch,
  questionSetPage,
  setQuestionSetPage,
  totalQuestionSetPages,
  copiedCode,
  copiedInviteCode,
  openAiGenModal,
  openCreateSet,
  fetchQuestionSets,
  handleToggleRequiresLogin,
  handleToggleSetActive,
  handleCopyShareLink,
  handleCopyFullInvite,
  setPreviewModalSet,
  handleViewSubmissions,
  setActiveSetForInvites,
  setShowPersonalizedInvitesModal,
  handleDownloadAdminIcs,
  handleDuplicateSet,
  openEditSet,
  handleDeleteQuestionSet,
}) {
  return (
    <div className="admin-qsets-section">
      <div className="admin-toolbar">
        <div className="admin-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Search question sets by title or type..."
            value={questionSetSearch}
            onChange={e => { setQuestionSetSearch(e.target.value); setQuestionSetPage(1); }}
          />
        </div>
        <button
          className="admin-btn-secondary"
          onClick={openAiGenModal}
          style={{
            background: 'linear-gradient(135deg, rgba(99,102,241,0.2) 0%, rgba(168,85,247,0.2) 100%)',
            borderColor: 'rgba(168,85,247,0.4)',
            color: '#e9d5ff',
            display: 'flex',
            alignItems: 'center',
            gap: '6px'
          }}
        >
          <Sparkles size={16} /> Generate with AI
        </button>
        <button className="admin-btn-primary" onClick={openCreateSet}>
          <Plus size={16} /> Create Question Set
        </button>
        <button className="admin-btn-icon" onClick={fetchQuestionSets} title="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Type & Role</th>
              <th>Questions</th>
              <th>Access</th>
              <th>Status</th>
              <th>Share Link</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {questionSets.map(qs => {
              const qCount = Array.isArray(qs.questions) ? qs.questions.length : 0;
              const shareUrl = `${window.location.origin}/ai-interview?token=${qs.share_code}`;
              const isCopied = copiedCode === qs.share_code;

              return (
                <tr key={qs.id}>
                  <td>
                    <div style={{ fontWeight: '700', color: '#fff', fontSize: '14px', marginBottom: '2px' }}>
                      {qs.title}
                    </div>
                    {qs.description && (
                      <div style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', maxWidth: '280px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {qs.description}
                      </div>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                      <span className={`admin-badge admin-badge-${qs.interview_type || 'technical'}`} style={{ textTransform: 'capitalize', fontSize: '11px', padding: '2px 8px', borderRadius: '6px' }}>
                        {qs.interview_type || 'Technical'}
                      </span>
                      {qs.settings?.roleName && (
                        <span style={{ fontSize: '11px', color: 'rgba(255,255,255,0.5)' }}>
                          {qs.settings.roleName}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span style={{ color: '#818cf8', fontWeight: '700' }}>{qCount} Qs</span>
                    <div style={{ fontSize: '11px', color: 'rgba(255,255,255,0.4)', textTransform: 'capitalize' }}>
                      {qs.difficulty || 'medium'}
                    </div>
                  </td>
                  <td>
                    <button
                      type="button"
                      onClick={() => handleToggleRequiresLogin(qs)}
                      style={{
                        background: qs.requires_login ? 'rgba(99,102,241,0.15)' : 'rgba(34,197,94,0.15)',
                        color: qs.requires_login ? '#a5b4fc' : '#86efac',
                        border: qs.requires_login ? '1px solid rgba(99,102,241,0.3)' : '1px solid rgba(34,197,94,0.3)',
                        padding: '3px 8px',
                        borderRadius: '6px',
                        fontSize: '11px',
                        fontWeight: '600',
                        cursor: 'pointer',
                        display: 'inline-block',
                      }}
                      title="Click to toggle candidate login requirement"
                    >
                      {qs.requires_login ? 'Login Req.' : 'Link Only'}
                    </button>
                    {qs.has_allowlist && <span style={{ display: 'block', width: 'fit-content', marginTop: '4px', fontSize: '10px', color: '#6ee7b7' }}>Email Allowlist</span>}
                    {qs.has_passcode && <span style={{ display: 'block', width: 'fit-content', marginTop: '4px', fontSize: '10px', color: '#c4b5fd' }}>Passcode</span>}
                    {(qs.scheduled_at || qs.settings?.scheduledAt) && (
                      <span style={{ display: 'block', width: 'fit-content', marginTop: '4px', fontSize: '10px', color: '#38bdf8', background: 'rgba(56,189,248,0.1)', padding: '2px 6px', borderRadius: '4px' }}>
                        🗓️ {new Date(qs.scheduled_at || qs.settings?.scheduledAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })} ({qs.scheduled_duration_minutes || qs.settings?.scheduledDurationMinutes || 45}m)
                      </span>
                    )}
                    {qs.expires_at && <span style={{ display: 'block', marginTop: '4px', fontSize: '10px', color: new Date(qs.expires_at) <= new Date() ? '#fca5a5' : 'rgba(255,255,255,.45)' }}>Expires {new Date(qs.expires_at).toLocaleDateString()}</span>}
                    {Number.isInteger(qs.max_attempts) && <span style={{ display: 'block', marginTop: '4px', fontSize: '10px', color: 'rgba(255,255,255,.45)' }}>{qs.attempts_started || 0}/{qs.max_attempts} attempts used</span>}
                  </td>
                  <td>
                    <button
                      className={`admin-status-toggle ${qs.is_active ? 'active' : 'inactive'}`}
                      onClick={() => handleToggleSetActive(qs)}
                      title="Click to toggle status"
                    >
                      {qs.is_active ? <ToggleRight size={20} /> : <ToggleLeft size={20} />}
                      <span>{qs.is_active ? 'Active' : 'Inactive'}</span>
                    </button>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <button
                        className="admin-btn-sm"
                        onClick={() => handleCopyShareLink(qs.share_code)}
                        style={{ background: isCopied ? 'rgba(34,197,94,0.15)' : 'rgba(99,102,241,0.15)', color: isCopied ? '#86efac' : '#a5b4fc', border: '1px solid rgba(99,102,241,0.3)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                        title={`Copy candidate invite link: ${shareUrl}`}
                      >
                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
                        <span style={{ fontSize: '11px', fontWeight: '600' }}>
                          {isCopied ? 'Copied!' : (qs.share_code?.length > 12 ? `${qs.share_code.slice(0, 8)}...` : qs.share_code)}
                        </span>
                      </button>
                      <button
                        className="admin-btn-sm"
                        onClick={() => handleCopyFullInvite(qs)}
                        style={{ background: copiedInviteCode === qs.share_code ? 'rgba(34,197,94,0.15)' : 'rgba(56,189,248,0.12)', color: copiedInviteCode === qs.share_code ? '#86efac' : '#38bdf8', border: '1px solid rgba(56,189,248,0.25)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                        title="Copy formatted email/Slack invitation template with full schedule details"
                      >
                        {copiedInviteCode === qs.share_code ? <Check size={13} /> : <Share2 size={13} />}
                        <span style={{ fontSize: '11px' }}>Invite</span>
                      </button>
                      <a
                        href={shareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="admin-btn-icon"
                        title="Open candidate lobby in new tab"
                        style={{ width: '28px', height: '28px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        <ExternalLink size={13} />
                      </a>
                    </div>
                  </td>
                  <td className="admin-actions-cell">
                    <button
                      className="admin-btn-sm"
                      style={{ background: 'rgba(59, 130, 246, 0.1)', color: '#93c5fd', border: '1px solid rgba(59, 130, 246, 0.25)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                      onClick={() => setPreviewModalSet(qs)}
                      title="Preview interview sequence"
                    >
                      <Eye size={13} />
                      <span style={{ fontSize: '11px' }}>Preview</span>
                    </button>
                    <button
                      className="admin-btn-sm"
                      style={{ background: 'rgba(129, 140, 248, 0.1)', color: '#a5b4fc', border: '1px solid rgba(129, 140, 248, 0.25)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                      onClick={() => handleViewSubmissions(qs)}
                      title="View candidate submissions"
                    >
                      <BarChart3 size={13} />
                      <span style={{ fontSize: '11px' }}>Results</span>
                    </button>
                    <button
                      className="admin-btn-sm"
                      style={{ background: 'rgba(16, 185, 129, 0.1)', color: '#6ee7b7', border: '1px solid rgba(16, 185, 129, 0.25)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                      onClick={() => {
                        setActiveSetForInvites(qs);
                        setShowPersonalizedInvitesModal(true);
                      }}
                      title="Generate candidate personalized invite links"
                    >
                      <Share2 size={13} />
                      <span style={{ fontSize: '11px' }}>Invites</span>
                    </button>
                    {(qs.scheduled_at || qs.settings?.scheduledAt) && (
                      <button
                        className="admin-btn-sm"
                        style={{ background: 'rgba(56, 189, 248, 0.1)', color: '#38bdf8', border: '1px solid rgba(56, 189, 248, 0.25)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                        onClick={() => handleDownloadAdminIcs(qs)}
                        title="Download .ICS Calendar Invitation"
                      >
                        <Download size={13} />
                        <span style={{ fontSize: '11px' }}>.ICS</span>
                      </button>
                    )}
                    <button
                      className="admin-btn-sm"
                      style={{ background: 'rgba(255, 255, 255, 0.05)', color: '#cbd5e1', border: '1px solid rgba(255, 255, 255, 0.15)', padding: '4px 8px', gap: '4px', display: 'flex', alignItems: 'center' }}
                      onClick={() => handleDuplicateSet(qs)}
                      title="Duplicate / Clone Question Set"
                    >
                      <Copy size={13} />
                      <span style={{ fontSize: '11px' }}>Clone</span>
                    </button>
                    <button className="admin-btn-sm promote" onClick={() => openEditSet(qs)} title="Edit Question Set">
                      <Edit3 size={14} />
                    </button>
                    <button
                      className="admin-btn-sm delete"
                      onClick={() => handleDeleteQuestionSet(qs.id)}
                      title="Delete Question Set"
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              );
            })}
            {questionSets.length === 0 && (
              <tr>
                <td colSpan={7} className="admin-empty">
                  No question sets found. Click "Create Question Set" to add one!
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {totalQuestionSetPages > 1 && (
        <Pagination current={questionSetPage} total={totalQuestionSetPages} onChange={setQuestionSetPage} />
      )}
    </div>
  );
}
