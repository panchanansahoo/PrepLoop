import { RefreshCw, Search, Shield, ShieldCheck, Trash2, UserX } from 'lucide-react';
import { Pagination } from './AdminPrimitives';

export function AdminUsersTab({
  users,
  userSearch,
  setUserSearch,
  userRoleFilter,
  setUserRoleFilter,
  userPage,
  setUserPage,
  totalUserPages,
  fetchUsers,
  handleRoleChange,
  handleDeleteUser,
}) {
  return (
    <div className="admin-users-section">
      <div className="admin-toolbar">
        <div className="admin-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Search by name or email..."
            value={userSearch}
            onChange={e => { setUserSearch(e.target.value); setUserPage(1); }}
          />
        </div>
        <select
          value={userRoleFilter}
          onChange={e => { setUserRoleFilter(e.target.value); setUserPage(1); }}
          className="admin-select"
          style={{ colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
        >
          <option value="" style={{ backgroundColor: '#161822', color: '#ffffff' }}>All Roles</option>
          <option value="user" style={{ backgroundColor: '#161822', color: '#ffffff' }}>User</option>
          <option value="admin" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Admin</option>
        </select>
        <button className="admin-btn-icon" onClick={fetchUsers} title="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Email</th>
              <th>Role</th>
              <th>Tier</th>
              <th>Joined</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id}>
                <td className="admin-user-cell">
                  <div className="admin-avatar">{(u.full_name || u.email || '?')[0].toUpperCase()}</div>
                  <span>{u.full_name || '—'}</span>
                </td>
                <td>{u.email || '—'}</td>
                <td>
                  <span className={`admin-role-badge ${u.role}`}>
                    {u.role === 'admin' ? <ShieldCheck size={12} /> : <Shield size={12} />}
                    {u.role}
                  </span>
                </td>
                <td><span className="admin-tier-badge">{u.subscription_tier || 'free'}</span></td>
                <td>{u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}</td>
                <td className="admin-actions-cell">
                  {u.role === 'user' ? (
                    <button
                      className="admin-btn-sm promote"
                      onClick={() => handleRoleChange(u.id, 'admin')}
                      title="Promote to Admin"
                    >
                      <ShieldCheck size={14} /> Promote
                    </button>
                  ) : (
                    <button
                      className="admin-btn-sm demote"
                      onClick={() => handleRoleChange(u.id, 'user')}
                      title="Demote to User"
                    >
                      <UserX size={14} /> Demote
                    </button>
                  )}
                  <button
                    className="admin-btn-sm delete"
                    onClick={() => handleDeleteUser(u.id, u.email)}
                    title="Delete User"
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr><td colSpan={6} className="admin-empty">No users found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {totalUserPages > 1 && (
        <Pagination current={userPage} total={totalUserPages} onChange={setUserPage} />
      )}
    </div>
  );
}
