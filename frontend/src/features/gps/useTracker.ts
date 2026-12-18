import { useEffect, useState, useSyncExternalStore } from 'react';
import { tracker } from './tracker';
import { queueEvents, queueStats, getMeta, type QueueStats } from './queue';
import type { LastSync } from './sync';

export const useTracker = () => useSyncExternalStore(tracker.subscribe, tracker.getState);

/** Live counts of the offline queue plus the last successful sync (also written by the SW). */
export function useQueue() {
  const [stats, setStats] = useState<QueueStats | null>(null);
  const [lastSync, setLastSync] = useState<LastSync | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const [s, l] = await Promise.all([queueStats(), getMeta<LastSync>('lastSync')]);
      if (alive) { setStats(s); setLastSync(l ?? null); }
    };
    void refresh();
    queueEvents.addEventListener('change', refresh);
    const id = setInterval(refresh, 5000); // the service worker can change the queue too
    return () => { alive = false; queueEvents.removeEventListener('change', refresh); clearInterval(id); };
  }, []);
  return { stats, lastSync };
}

/** Re-renders every second (durations, "x seconds ago"). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
