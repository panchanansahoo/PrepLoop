import { useEffect, useState } from 'react';
import { sheetRequest } from './PrepSheet';

export default function PrepSheetHistory({ onOpen, onRemove }) {
  const [page, setPage] = useState(0);
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    setList(null);
    setError('');
    sheetRequest('?page=' + page)
      .then((data) => {
        if (active) setList(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [page, refresh]);

  async function handleItem(item, remove) {
    if (remove && !window.confirm('Delete this prep sheet from your account?')) return;
    setPending(true);
    try {
      const data = await sheetRequest('/' + item.analysis_id, remove ? 'DELETE' : 'GET');
      if (!remove) return onOpen(data);
      onRemove(item.analysis_id);
      if (page && list.items.length === 1) setPage(page - 1);
      else setRefresh((n) => n + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-3 text-sm" aria-label="Prep history">
      {error && (
        <p role="alert" className="text-rose-300">
          {error}{' '}
          <button className="underline" onClick={() => setRefresh((n) => n + 1)}>
            Retry
          </button>
        </p>
      )}
      {!list && !error && <p role="status">Loading saved sheets…</p>}
      {list?.items.length === 0 && (
        <p className="text-slate-300">You’ll find your completed analyses here.</p>
      )}
      {list?.items.map((item) => (
        <div
          key={item.analysis_id}
          className="flex items-center gap-3 rounded-xl border border-slate-700 p-4"
        >
          <button
            disabled={pending}
            onClick={() => handleItem(item, false)}
            className="min-w-0 flex-1 break-words text-left hover:text-indigo-300"
          >
            <strong>{item.job_title || 'Interview prep'}</strong>
            <span className="mt-1 block text-xs text-slate-400">
              {new Date(item.created_at).toLocaleString()} ·{' '}
              {item.score == null ? 'Coverage unavailable' : item.score + '% coverage'}
            </span>
          </button>
          <button
            disabled={pending}
            className="p-2 text-rose-300"
            onClick={() => handleItem(item, true)}
          >
            Delete
          </button>
        </div>
      ))}
      <div className="flex justify-between text-indigo-300">
        {page > 0 && (
          <button disabled={pending} onClick={() => setPage(page - 1)}>
            Previous
          </button>
        )}
        {list?.hasMore && (
          <button disabled={pending} onClick={() => setPage(page + 1)}>
            Next
          </button>
        )}
      </div>
    </section>
  );
}
