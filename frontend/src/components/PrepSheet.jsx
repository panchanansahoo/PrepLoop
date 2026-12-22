import { useState } from 'react';
import { Download, ChevronDown, RefreshCcw } from 'lucide-react';
import { authFetch } from '../utils/authFetch';
import { buildApiUrl } from '../utils/safeApiUrl';

export async function sheetRequest(path, method = 'GET', body) {
  const response = await authFetch(buildApiUrl('/resume/prep-sheets' + path), {
    method,
    ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const info = await response.json().catch(() => ({}));
    throw new Error(info.error || 'Unable to access this prep sheet. Please retry.');
  }
  if (path === '/pdf') return response.blob();
  if (response.status !== 204) return response.json();
}

function SkillList({ skills, title, tone }) {
  return (
    <section className="rounded-xl border border-slate-700 p-4">
      <h3 className={'mb-3 text-sm font-semibold ' + tone}>{title}</h3>
      <div className="flex flex-wrap gap-2">
        {skills.length ? (
          skills.map((skill) => (
            <span key={skill} className="rounded-lg bg-slate-800 px-2.5 py-1 text-sm">
              {skill}
            </span>
          ))
        ) : (
          <span className="text-sm text-slate-400">None</span>
        )}
      </div>
    </section>
  );
}

export default function PrepSheet({ result, onSaved }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { matchedSkills, missingSkills, matchScore, saved, retryTicket } = result;

  async function act(action) {
    setBusy(true);
    setError('');
    try {
      const body = saved ? { analysisId: result.analysisId } : { ticket: retryTicket };
      if (action === 'retry') {
        await sheetRequest('/retry', 'POST', body);
        onSaved();
      } else {
        const blob = await sheetRequest('/pdf', 'POST', body);
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'preploop-interview-prep.pdf';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="space-y-5 break-words" aria-label="Interview prep sheet">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">{result.jobTitle || 'Interview prep'}</h2>
          <p className="text-xs text-slate-400" role="status">
            {new Date(result.createdAt).toLocaleDateString()} ·{' '}
            {saved ? 'Saved to history' : 'Unable to save to history'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {!saved && (
            <button
              disabled={busy}
              onClick={() => act('retry')}
              className="flex items-center gap-2 text-amber-300"
            >
              <RefreshCcw size={15} />
              Retry save
            </button>
          )}
          <button
            disabled={busy}
            onClick={() => act('pdf')}
            className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-white hover:bg-indigo-500"
          >
            <Download size={16} />
            Download PDF
          </button>
        </div>
      </header>
      {error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
      {matchScore == null ? (
        <div className="rounded-xl bg-slate-800 p-4">
          <strong>Coverage unavailable</strong>
          <p className="mt-1 text-sm text-slate-300">
            We couldn’t identify skills in this job description. Try the general interview questions
            below.
          </p>
        </div>
      ) : (
        <>
          <div className="rounded-xl bg-slate-950/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold">JD skill coverage</h3>
                <p className="text-sm text-slate-400">
                  {matchedSkills.length} of {matchedSkills.length + missingSkills.length} skills
                  matched
                </p>
              </div>
              <strong className="text-3xl">{matchScore}%</strong>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-slate-700"
              role="progressbar"
              aria-label="JD skill coverage"
              aria-valuenow={matchScore}
            >
              <div className="h-full bg-indigo-400" style={{ width: matchScore + '%' }} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <SkillList title="Matched skills" skills={matchedSkills} tone="text-emerald-300" />
            <SkillList title="Missing skills" skills={missingSkills} tone="text-amber-300" />
          </div>
        </>
      )}
      <section>
        <h3 className="mb-2 font-semibold">Talking points</h3>
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-300">
          {result.talkingPoints.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="mb-3 font-semibold">Practice questions</h3>
        {result.practiceQuestions.map((item, index) => (
          <div key={index} className="mb-3 rounded-xl border border-slate-700 p-4 text-sm">
            <p className="mb-3 font-medium">
              {index + 1}. {item.question}
            </p>
            {[
              ['Hint', item.hint],
              ['Sample answer', item.sample_answer],
            ].map(([title, text]) => (
              <details className="group border-t border-slate-800 py-2" key={title}>
                <summary className="flex cursor-pointer items-center justify-between text-indigo-300">
                  {title}
                  <ChevronDown className="group-open:rotate-180" size={16} />
                </summary>
                <p className="mt-2 whitespace-pre-wrap leading-relaxed text-slate-300">{text}</p>
              </details>
            ))}
          </div>
        ))}
      </section>
    </article>
  );
}
