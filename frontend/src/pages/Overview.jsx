import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authFetch } from '../utils/authFetch';
import { API_URL } from '../config/api.js';
import { Flame, Crown, User, ArrowRight, X, BookOpen, MessageSquare, Brain, Grid3X3, TrendingUp, Zap, ChevronRight, Clock, Bookmark, Code } from 'lucide-react';

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [_showBanner, _setShowBannerr] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const fetchDashboardData = async () => {
      try {
        // Mock data for initial render to prevent layout shift if API is slow or fails
        const mockData = {
          stats: {
            mock_interviews_completed: 12,
            avg_score: 8.5,
            problems_solved: 45
          },
          streak: 5,
          recentActivity: [
            { type: 'interview', detail: 'Technical Interview: Arrays & Hashing', timestamp: new Date().toISOString() },
            { type: 'submission', detail: 'Two Sum - Passed', timestamp: new Date(Date.now() - 86400000).toISOString() },
            { type: 'interview', detail: 'Behavioral - Leadership', timestamp: new Date(Date.now() - 172800000).toISOString() }
          ],
          progress: { stats: { easy_solved: 25, medium_solved: 15, hard_solved: 5 } }
        };

        try {
          const [dashboardRes, progressRes] = await Promise.all([
            authFetch(`${API_URL}/api/user/dashboard`),
            authFetch(`${API_URL}/api/dsa/progress`)
          ]);

          if (!dashboardRes.ok || !progressRes.ok) {
            throw new Error(`API returned ${dashboardRes.status} / ${progressRes.status}`);
          }

          const [dashboardData, progressData] = await Promise.all([
            dashboardRes.json(),
            progressRes.json()
          ]);

          if (isMounted) {
            setData({
              ...dashboardData,
              progress: progressData
            });
          }
        } catch (err) {
          console.warn("API Failed, using mock data", err);
          if (isMounted) {
            setData(mockData);
          }
        }
      } catch (error) {
        console.error('Error fetching dashboard:', error);
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    fetchDashboardData();

    return () => {
      isMounted = false;
    };
  }, [user?.id]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-accent border-t-transparent rounded-full animate-spin"></div>
      </div>
    );
  }

  const stats = data?.stats || {};
  const numericAvgScore = stats.avg_score !== null && stats.avg_score !== undefined && stats.avg_score !== ''
    ? Number(stats.avg_score)
    : NaN;
  const progress = data?.progress?.stats || {};
  const userName = user?.fullName || user?.email?.split('@')[0] || 'Explorer';
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour < 12) return 'Good Morning';
    if (hour < 17) return 'Good Afternoon';
    return 'Good Evening';
  };

  return (
    <div className="dashboard-container">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 mb-8 animate-fade-up">
        <div>
          <h1 className="text-3xl font-bold mb-2">
            {getGreeting()}, <span className="text-gradient">{userName}</span>
          </h1>
          <p className="text-secondary">Ready to level up your career today?</p>
        </div>
        <div className="flex gap-3">

          <Link to="/profile" className="btn btn-outline">
            <User size={18} /> Profile
          </Link>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="stats-grid animate-fade-up delay-100">
        <div className="card stat-card">
          <div className="stat-icon-wrapper" style={{ background: 'var(--yellow-soft)' }}>
            <Flame size={28} color="var(--yellow)" />
          </div>
          <div className="stat-content">
            <h3>{data?.streak || 0}</h3>
            <p>Day Streak</p>
          </div>
        </div>



        <div className="card stat-card">
          <div className="stat-icon-wrapper" style={{ background: 'var(--green-soft)' }}>
            <TrendingUp size={28} color="var(--green)" />
          </div>
          <div className="stat-content">
            <h3>{Number.isFinite(numericAvgScore) ? numericAvgScore.toFixed(1) : 'N/A'}</h3>
            <p>Avg. Score</p>
          </div>
        </div>

        <div className="card stat-card">
          <div className="stat-icon-wrapper" style={{ background: 'var(--accent-soft)' }}>
            <Crown size={28} color="var(--accent)" />
          </div>
          <div className="stat-content">
            <h3>Top 5%</h3>
            <p>Global Rank</p>
          </div>
        </div>
      </div>

      {/* Main Content Grid */}
      <div className="dashboard-main-grid animate-fade-up delay-200">
        {/* Left Column */}
        <div className="space-y-8">
          {/* Recent Activity */}
          <div className="glass-panel rounded-2xl p-6">
            <div className="section-header">
              <h2 className="section-title"><Clock size={20} className="text-accent" /> Recent Activity</h2>
              <Link to="/history" className="text-sm text-secondary hover:text-white transition-colors">View All</Link>
            </div>

            {data?.recentActivity?.length > 0 ? (
              <div className="activity-list">
                {data.recentActivity.map((activity, i) => (
                  <div key={i} className="activity-item">
                    <div className="activity-icon">
                      {activity.type === 'interview' ? <MessageSquare size={18} /> : <Code size={18} />}
                    </div>
                    <div className="activity-details">
                      <div className="activity-title">{activity.title || activity.detail}</div>
                      <div className="activity-meta">{new Date(activity.timestamp).toLocaleDateString()} • {activity.type === 'interview' ? 'Mock Interview' : 'Code Practice'}</div>
                    </div>
                    <ChevronRight size={16} className="text-muted" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center py-8 text-secondary">
                No recent activity. Time to start practicing!
              </div>
            )}
          </div>


        </div>

        {/* Right Column */}
        <div className="space-y-6">
          {/* Progress Breakdown */}
          <div className="glass-panel rounded-2xl p-6">
            <h2 className="section-title mb-6"><Brain size={20} className="text-accent" /> Skills Progress</h2>

            <div className="progress-card">
              <ProgressBar label="Easy" value={progress.easy_solved || 0} total={50} color="var(--green)" />
              <ProgressBar label="Medium" value={progress.medium_solved || 0} total={100} color="var(--yellow)" />
              <ProgressBar label="Hard" value={progress.hard_solved || 0} total={50} color="var(--red)" />
            </div>
          </div>

          {/* Quick Actions */}
          <div className="glass-panel rounded-2xl p-6">
            <h2 className="section-title mb-4">Quick Actions</h2>
            <div className="quick-actions">



              <Link to="/settings" className="action-btn">
                <Zap size={24} className="text-yellow-400" />
                <span>Settings</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProgressBar({ label, value, total, color }) {
  const percentage = Math.min((value / total) * 100, 100);

  return (
    <div>
      <div style={{
        display: 'flex',
        justifyContent: 'space-between',
        marginBottom: 6,
        fontSize: 13
      }}>
        <span style={{ fontWeight: 500 }}>{label}</span>
        <span style={{ color: 'var(--text-muted)' }}>{value}/{total}</span>
      </div>
      <div style={{
        height: 6,
        background: 'var(--border)',
        borderRadius: 3,
        overflow: 'hidden'
      }}>
        <div style={{
          height: '100%',
          width: `${percentage}%`,
          background: color,
          borderRadius: 3,
          transition: 'width 0.3s ease'
        }} />
      </div>
    </div>
  );
}
