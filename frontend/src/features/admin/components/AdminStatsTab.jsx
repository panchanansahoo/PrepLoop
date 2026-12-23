import { BarChart3, FileText, MessageSquare, TrendingUp, Users } from 'lucide-react';
import { StatCard } from './AdminPrimitives';

export function AdminStatsTab({ stats }) {
  if (!stats) return null;

  return (
    <div className="admin-stats-grid">
      <StatCard label="Total Users" value={stats.totalUsers} icon={Users} color="#6366f1" />
      <StatCard label="New (7d)" value={stats.newUsersLast7Days} icon={TrendingUp} color="#22c55e" />
      <StatCard label="Submissions" value={stats.totalSubmissions} icon={FileText} color="#f59e0b" />
      <StatCard label="Interviews" value={stats.totalInterviews} icon={BarChart3} color="#ec4899" />
      <StatCard label="Posts" value={stats.totalPosts} icon={MessageSquare} color="#8b5cf6" />
      <StatCard label="Replies" value={stats.totalReplies} icon={MessageSquare} color="#14b8a6" />

      {stats.subscriptionBreakdown && (
        <div className="admin-stats-card wide">
          <h3>Subscription Tiers</h3>
          <div className="tier-bars">
            {stats.subscriptionBreakdown.map(t => (
              <div key={t.subscription_tier} className="tier-bar-row">
                <span className="tier-label">{t.subscription_tier || 'free'}</span>
                <div className="tier-bar-track">
                  <div
                    className="tier-bar-fill"
                    style={{ width: `${Math.min((t.count / stats.totalUsers) * 100, 100)}%` }}
                  />
                </div>
                <span className="tier-count">{t.count}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
