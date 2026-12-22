import { ChevronLeft, ChevronRight } from 'lucide-react';

export function getSubmissionDecision(sub) {
  if (sub?.scores?.decision) return sub.scores.decision;
  const score = sub?.overall_score ?? 0;
  if (score >= 70) return 'qualified';
  if (score >= 55) return 'review_needed';
  return 'rejected';
}

export function StatCard({ label, value, icon: Icon, color }) {
  return (
    <div className="admin-stats-card">
      <div className="admin-stats-icon" style={{ background: `${color}22`, color }}>
        <Icon size={20} />
      </div>
      <div className="admin-stats-info">
        <span className="admin-stats-value">{value ?? '—'}</span>
        <span className="admin-stats-label">{label}</span>
      </div>
    </div>
  );
}

export function Pagination({ current, total, onChange }) {
  return (
    <div className="admin-pagination">
      <button
        className="admin-page-btn"
        disabled={current <= 1}
        onClick={() => onChange(current - 1)}
      >
        <ChevronLeft size={16} />
      </button>
      <span className="admin-page-info">
        Page {current} of {total}
      </span>
      <button
        className="admin-page-btn"
        disabled={current >= total}
        onClick={() => onChange(current + 1)}
      >
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
