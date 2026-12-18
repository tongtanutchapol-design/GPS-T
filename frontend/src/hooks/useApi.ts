import { useCallback, useEffect, useRef, useState } from 'react';

/** Loads data with loading/error state; `reload` re-runs it. Stale responses are ignored. */
export function useApi<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;

  const run = useCallback(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    loadRef.current(ctrl.signal).then(
      (d) => { if (!ctrl.signal.aborted) { setData(d); setLoading(false); } },
      (e) => { if (!ctrl.signal.aborted) { setError(e); setLoading(false); } },
    );
    return ctrl;
  }, []);

  useEffect(() => {
    const ctrl = run();
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload: run, setData };
}
