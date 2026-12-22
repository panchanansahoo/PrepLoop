import { useEffect, useRef, useState } from 'react';
import PrepSheet from './PrepSheet';
import PrepSheetHistory from './PrepSheetHistory';
import { ResumeGapAnalysisRequestSchema } from '@preploop/contracts/jobs';
import { AlertTriangle, Loader2, Sparkles, Target, X } from 'lucide-react';
import { authFetch } from '../utils/authFetch';
import { buildApiUrl } from '../utils/safeApiUrl';

export default function ResumeGapAnalyzerModal({
  isOpen,
  onClose,
  initialJobTitle = '',
  initialCompany = '',
  initialJobDescription = '',
  initialResumeText = '',
}) {
  const [resumeText, setResumeText] = useState(initialResumeText);
  const [jobDescription, setJobDescription] = useState(initialJobDescription);
  const [jobTitle, setJobTitle] = useState(initialJobTitle);
  const [company, setCompany] = useState(initialCompany);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [view, setView] = useState('form');
  const dialog = useRef(null);

  useEffect(() => {
    const element = dialog.current;
    if (!isOpen || !element) return;
    if (element.showModal) element.showModal();
    else element.setAttribute('open', '');
    return () => element.close?.();
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setJobTitle(initialJobTitle);
    setCompany(initialCompany);
    setJobDescription(initialJobDescription);
    if (initialResumeText) {
      setResumeText(initialResumeText);
    }
    setError('');
    setView('form');
    setResult(null);
  }, [isOpen, initialJobTitle, initialCompany, initialJobDescription, initialResumeText]);

  if (!isOpen) return null;

  const handleAnalyze = async (e) => {
    e.preventDefault();
    setError('');
    const parsed = ResumeGapAnalysisRequestSchema.safeParse({
      resumeText,
      jobDescription,
      jobTitle: jobTitle || undefined,
      company: company || undefined,
    });
    if (!parsed.success) {
      setError(
        parsed.error.issues?.[0]?.message || 'Please provide valid resume and job description text.'
      );
      return;
    }

    setResult(null);
    setLoading(true);
    try {
      const res = await authFetch(buildApiUrl('/resume/gap-analysis'), {
        method: 'POST',
        timeoutMs: 340000,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || 'Failed to analyze resume fit');
      }
      setResult(data);
      setView('sheet');
    } catch (err) {
      setError(err.message || 'Unable to analyze resume fit right now.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-label="Resume and job description"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-3xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-black/70 sm:p-6"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label="Close resume gap analysis"
        className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
      >
        <X size={18} />
      </button>

      <div className="mb-4 flex items-center gap-2.5 pr-7">
        <div className="rounded-xl bg-indigo-500/20 p-2 text-indigo-400">
          <Target size={20} />
        </div>
        <div>
          <h2 className="text-lg font-bold text-white">Resume fit &amp; interview prep</h2>
          <p className="text-xs text-slate-400">
            Identify missing skills, talking points, and tailored interview questions.
          </p>
        </div>
      </div>

      <nav aria-label="Prep sheets" className="mb-5 flex gap-5 border-b border-slate-700 text-sm">
        {[
          ['form', 'New analysis'],
          ['history', 'Saved sheets'],
        ].map(([key, label]) => (
          <button
            key={key}
            disabled={loading}
            aria-current={view === key ? 'page' : undefined}
            className={
              view === key
                ? 'border-b-2 border-indigo-400 pb-2 text-indigo-200'
                : 'pb-2 text-slate-300'
            }
            onClick={() => {
              setView(key);
              setError('');
            }}
          >
            {label}
          </button>
        ))}
        {result && (
          <button
            disabled={loading}
            className="pb-2 text-indigo-200"
            onClick={() => setView('sheet')}
          >
            Prep sheet
          </button>
        )}
      </nav>

      {view === 'form' && (
        <form onSubmit={handleAnalyze} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Target Role (e.g. Backend Engineer)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
            />
            <input
              type="text"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              placeholder="Company (e.g. Stripe)"
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Job Description</label>
            <textarea
              rows={4}
              aria-label="Job Description"
              value={jobDescription}
              onChange={(e) => setJobDescription(e.target.value)}
              placeholder="Paste the job description or required skills..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Your Resume Text
            </label>
            <textarea
              rows={4}
              aria-label="Your Resume Text"
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
              placeholder="Paste your resume summary, experience, and skills..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white placeholder-slate-500"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              <AlertTriangle size={14} />
              <span>{error}</span>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="submit"
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-500 disabled:opacity-60"
            >
              {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {loading ? 'Analyzing and saving…' : 'Analyze My Resume Fit'}
            </button>
          </div>
        </form>
      )}

      {view === 'sheet' && result && (
        <PrepSheet
          key={result.analysisId}
          result={result}
          onSaved={() =>
            setResult((current) => ({ ...current, saved: true, retryTicket: undefined }))
          }
        />
      )}
      {view === 'history' && (
        <PrepSheetHistory
          onOpen={(sheet) => {
            setResult(sheet);
            setView('sheet');
          }}
          onRemove={(id) => setResult((current) => (current?.analysisId === id ? null : current))}
        />
      )}
    </dialog>
  );
}
