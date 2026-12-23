import { MessageSquare, RefreshCw, Trash2 } from 'lucide-react';
import { Pagination } from './AdminPrimitives';

export function AdminContentTab({
  content,
  contentType,
  setContentType,
  contentPage,
  setContentPage,
  totalContentPages,
  fetchContent,
  handleDeleteContent,
}) {
  return (
    <div className="admin-content-section">
      <div className="admin-toolbar">
        <select
          value={contentType}
          onChange={e => { setContentType(e.target.value); setContentPage(1); }}
          className="admin-select"
          style={{ colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
        >
          <option value="posts" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Posts</option>
          <option value="replies" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Replies</option>
        </select>
        <button className="admin-btn-icon" onClick={fetchContent} title="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="admin-content-list">
        {content.map(item => (
          <div key={item.id} className="admin-content-card">
            <div className="admin-content-header">
              <span className="admin-content-author">
                {item.profiles?.full_name || 'Unknown'}
              </span>
              <span className="admin-content-date">
                {item.created_at ? new Date(item.created_at).toLocaleDateString() : ''}
              </span>
            </div>
            {item.title && <h4 className="admin-content-title">{item.title}</h4>}
            <p className="admin-content-body">
              {(item.content || item.body || '').slice(0, 200)}
              {(item.content || item.body || '').length > 200 ? '...' : ''}
            </p>
            <div className="admin-content-footer">
              {item.category && <span className="admin-content-tag">{item.category}</span>}
              <button
                className="admin-btn-sm delete"
                onClick={() => handleDeleteContent(contentType, item.id)}
              >
                <Trash2 size={14} /> Delete
              </button>
            </div>
          </div>
        ))}
        {content.length === 0 && (
          <div className="admin-empty-state">
            <MessageSquare size={32} />
            <p>No {contentType} found</p>
          </div>
        )}
      </div>

      {totalContentPages > 1 && (
        <Pagination current={contentPage} total={totalContentPages} onChange={setContentPage} />
      )}
    </div>
  );
}
