import {
  Edit3,
  ExternalLink,
  Plus,
  RefreshCw,
  Search,
  ToggleLeft,
  ToggleRight,
  Trash2,
  X,
} from 'lucide-react';
import { Pagination } from './AdminPrimitives';

export function AdminJobsTab({
  jobs,
  jobSearch,
  setJobSearch,
  jobPage,
  setJobPage,
  totalJobPages,
  openCreateJob,
  openEditJob,
  fetchJobs,
  handleToggleJob,
  handleDeleteJob,
}) {
  return (
    <div className="admin-jobs-section">
      <div className="admin-toolbar">
        <div className="admin-search">
          <Search size={16} />
          <input
            type="text"
            placeholder="Search jobs..."
            value={jobSearch}
            onChange={e => { setJobSearch(e.target.value); setJobPage(1); }}
          />
        </div>
        <button className="admin-btn-primary" onClick={openCreateJob}>
          <Plus size={16} /> Add Job
        </button>
        <button className="admin-btn-icon" onClick={fetchJobs} title="Refresh">
          <RefreshCw size={16} />
        </button>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Title</th>
              <th>Company</th>
              <th>Category</th>
              <th>Type</th>
              <th>Status</th>
              <th>Deadline</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {jobs.map(job => (
              <tr key={job.id} className={!job.is_active ? 'inactive-row' : ''}>
                <td className="admin-job-title-cell">
                  <span className="admin-job-title">{job.title}</span>
                  {job.apply_link && (
                    <a href={job.apply_link} target="_blank" rel="noopener noreferrer" className="admin-job-link">
                      <ExternalLink size={12} />
                    </a>
                  )}
                </td>
                <td>{job.company || '—'}</td>
                <td><span className="admin-content-tag">{job.category}</span></td>
                <td><span className="admin-tier-badge">{job.type || job.job_type}</span></td>
                <td>
                  <button
                    className={`admin-btn-sm ${job.is_active ? 'promote' : 'demote'}`}
                    onClick={() => handleToggleJob(job.id)}
                    title={job.is_active ? 'Deactivate' : 'Activate'}
                  >
                    {job.is_active ? <ToggleRight size={14} /> : <ToggleLeft size={14} />}
                    {job.is_active ? 'Active' : 'Inactive'}
                  </button>
                </td>
                <td>{job.deadline ? new Date(job.deadline).toLocaleDateString() : '—'}</td>
                <td className="admin-actions-cell">
                  <button className="admin-btn-sm promote" onClick={() => openEditJob(job)} title="Edit">
                    <Edit3 size={14} />
                  </button>
                  <button
                    className="admin-btn-sm delete"
                    onClick={() => handleDeleteJob(job.id, job.title)}
                    title="Delete"
                  >
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
            ))}
            {jobs.length === 0 && (
              <tr><td colSpan={7} className="admin-empty">No jobs found</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {totalJobPages > 1 && (
        <Pagination current={jobPage} total={totalJobPages} onChange={setJobPage} />
      )}
    </div>
  );
}

export function AdminJobModal({
  editingJob,
  jobForm,
  setJobForm,
  formLabels,
  handleJobSubmit,
  onClose,
}) {
  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div className="admin-modal" onClick={e => e.stopPropagation()}>
        <div className="admin-modal-header">
          <h2>{editingJob ? 'Edit Job' : 'Create Job'}</h2>
          <button className="admin-modal-close" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        <form onSubmit={handleJobSubmit} className="admin-job-form">
          <div className="form-row">
            <div className="form-group">
              <label>Title *</label>
              <input
                type="text" required value={jobForm.title}
                onChange={e => setJobForm({ ...jobForm, title: e.target.value })}
                placeholder="e.g. Software Engineer"
              />
            </div>
            <div className="form-group">
              <label>Company *</label>
              <input
                type="text" required value={jobForm.company}
                onChange={e => setJobForm({ ...jobForm, company: e.target.value })}
                placeholder="e.g. TCS"
              />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Category</label>
              <select
                className="admin-select"
                value={jobForm.category}
                onChange={e => setJobForm({ ...jobForm, category: e.target.value })}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="fresher" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Fresher</option>
                <option value="off-campus" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Off-Campus</option>
                <option value="internship" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Internship</option>
                <option value="campus-drive" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Campus Drive</option>
                <option value="announcement" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Announcement</option>
              </select>
            </div>
            <div className="form-group">
              <label>Job Type</label>
              <select
                className="admin-select"
                value={jobForm.job_type}
                onChange={e => setJobForm({ ...jobForm, job_type: e.target.value })}
                style={{ width: '100%', colorScheme: 'dark', backgroundColor: '#12131a', color: '#ffffff' }}
              >
                <option value="full-time" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Full-Time</option>
                <option value="part-time" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Part-Time</option>
                <option value="internship" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Internship</option>
                <option value="contract" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Contract</option>
                <option value="remote" style={{ backgroundColor: '#161822', color: '#ffffff' }}>Remote</option>
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Location</label>
              <input
                type="text" value={jobForm.location}
                onChange={e => setJobForm({ ...jobForm, location: e.target.value })}
                placeholder="e.g. Bangalore, India"
              />
            </div>
            <div className="form-group">
              <label>Salary Range</label>
              <input
                type="text" value={jobForm.salary_range}
                onChange={e => setJobForm({ ...jobForm, salary_range: e.target.value })}
                placeholder="e.g. ₹3-6 LPA"
              />
            </div>
          </div>
          <div className="form-group">
            <label>Description</label>
            <textarea
              rows={3} value={jobForm.description}
              onChange={e => setJobForm({ ...jobForm, description: e.target.value })}
              placeholder="Brief job description..."
            />
          </div>
          <div className="form-group">
            <label>{formLabels.requirements}</label>
            <input
              type="text" value={jobForm.requirements}
              onChange={e => setJobForm({ ...jobForm, requirements: e.target.value })}
              placeholder="e.g. React, Node.js, SQL"
            />
          </div>
          <div className="form-row">
            <div className="form-group">
              <label>Apply Link *</label>
              <input
                type="url" required value={jobForm.apply_link}
                onChange={e => setJobForm({ ...jobForm, apply_link: e.target.value })}
                placeholder="https://..."
              />
            </div>
            <div className="form-group">
              <label>Deadline</label>
              <input
                type="date" value={jobForm.deadline}
                onChange={e => setJobForm({ ...jobForm, deadline: e.target.value })}
              />
            </div>
          </div>
          <div className="form-group">
            <label>Tags (comma-separated)</label>
            <input
              type="text" value={jobForm.tags}
              onChange={e => setJobForm({ ...jobForm, tags: e.target.value })}
              placeholder="e.g. freshers, remote, startup"
            />
          </div>
          <div className="form-group checkbox-group">
            <label>
              <input
                type="checkbox" checked={jobForm.is_active}
                onChange={e => setJobForm({ ...jobForm, is_active: e.target.checked })}
              />
              Active (visible to users)
            </label>
          </div>
          <div className="form-actions">
            <button type="button" className="admin-btn-cancel" onClick={onClose}>Cancel</button>
            <button type="submit" className="admin-btn-primary">
              {editingJob ? 'Update Job' : 'Create Job'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
