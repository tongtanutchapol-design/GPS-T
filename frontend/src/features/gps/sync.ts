// Uploads the offline queue: batches, ACK-based deletion, exponential backoff, failed queue.
// Runs in the page and in the service worker (Background Sync), so it only uses fetch + IndexedDB.
import { getDb, setMeta, queueEvents, type QueuedPoint } from './queue';

export const BATCH_SIZE = 100;
const MAX_BACKOFF_MS = 5 * 60_000;

/** 2 s, 4 s, 8 s ... capped at 5 min, plus jitter so many clients do not retry in lockstep. */
export function backoffMs(attempts: number, random = Math.random) {
  return Math.min(MAX_BACKOFF_MS, 2000 * 2 ** Math.max(0, attempts - 1)) + Math.floor(random() * 1000);
}

export interface SyncResult {
  sentPoints: number;
  sentActions: number;
  failed: number;
  offline: boolean;
  unauthorized: boolean;
}

export interface SyncOptions {
  /** Whether this device is still tracking the trip (lets the server undo INTERRUPTED). */
  isTracking?: (tripId: number) => boolean;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface LastSync { at: number; trips: Record<number, { status: string; actualDistanceKm: string }> }

const post = (f: typeof fetch, url: string, body: unknown) =>
  f(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const errorText = async (res: Response) => {
  const body = await res.json().catch(() => null);
  return `HTTP ${res.status}${body?.error?.message ? `: ${body.error.message}` : ''}`;
};

let running: Promise<SyncResult> | null = null;

/** Safe to call often: concurrent calls share one run. */
export function flushQueue(opts: SyncOptions = {}): Promise<SyncResult> {
  running ??= run(opts).finally(() => { running = null; });
  return running;
}

async function run({ isTracking = () => false, fetchImpl = fetch, now = Date.now }: SyncOptions): Promise<SyncResult> {
  const db = await getDb();
  const result: SyncResult = { sentPoints: 0, sentActions: 0, failed: 0, offline: false, unauthorized: false };
  const last: LastSync = { at: 0, trips: {} };

  const retryLater = async (store: 'points' | 'actions', items: { attempts: number }[], error: string) => {
    const tx = db.transaction(store, 'readwrite');
    for (const it of items) {
      const attempts = it.attempts + 1;
      await tx.store.put({ ...it, attempts, nextAttemptAt: now() + backoffMs(attempts), lastError: error } as never);
    }
    await tx.done;
  };
  const markFailed = async (store: 'points' | 'actions', items: object[], error: string) => {
    const tx = db.transaction(store, 'readwrite');
    for (const it of items) await tx.store.put({ ...it, state: 'failed', lastError: error } as never);
    await tx.done;
    result.failed += items.length;
  };

  // 1) GPS points, oldest first, grouped per trip
  const due = (await db.getAllFromIndex('points', 'byState', 'pending'))
    .filter((p) => p.nextAttemptAt <= now())
    .sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
  const byTrip = new Map<number, QueuedPoint[]>();
  for (const p of due) byTrip.set(p.tripId, [...(byTrip.get(p.tripId) ?? []), p]);

  outer: for (const [tripId, points] of byTrip) {
    for (let i = 0; i < points.length; i += BATCH_SIZE) {
      const chunk = points.slice(i, i + BATCH_SIZE);
      const payload = chunk.map(({ clientPointId, latitude, longitude, accuracy, speed, heading, recordedAt, segmentStart }) => ({
        clientPointId, latitude, longitude, accuracy, speed, heading, recordedAt, segmentStart,
      }));
      let res: Response;
      try {
        res = await post(fetchImpl, `/api/trips/${tripId}/locations/batch`, { points: payload, tracking: isTracking(tripId) });
      } catch {
        await retryLater('points', chunk, 'network error');
        result.offline = true;
        break outer; // offline: stop, everything stays queued
      }
      if (res.ok) {
        const body = (await res.json()) as { ackedIds: string[]; trip: { status: string; actualDistanceKm: string } };
        const tx = db.transaction('points', 'readwrite');
        for (const id of body.ackedIds) await tx.store.delete(id); // only what the server confirmed
        await tx.done;
        result.sentPoints += body.ackedIds.length;
        last.trips[tripId] = body.trip;
      } else if (res.status === 401) {
        result.unauthorized = true; // keep everything; uploads resume after sign-in
        break outer;
      } else if (res.status >= 500 || res.status === 429 || res.status === 408) {
        await retryLater('points', chunk, await errorText(res));
        continue outer; // server trouble: back off this trip
      } else {
        await markFailed('points', chunk, await errorText(res)); // permanent: keep for the user to inspect
      }
    }
  }

  // 2) Trip actions (pause/resume/stop/cancel), strictly in order per trip
  if (!result.offline && !result.unauthorized) {
    const actions = (await db.getAllFromIndex('actions', 'byState', 'pending')).sort((a, b) => a.id! - b.id!);
    const blocked = new Set<number>();
    for (const a of actions) {
      if (blocked.has(a.tripId)) continue;
      if (a.nextAttemptAt > now()) { blocked.add(a.tripId); continue; }
      let res: Response;
      try {
        res = await post(fetchImpl, `/api/trips/${a.tripId}/${a.type}`, { at: a.at });
      } catch {
        await retryLater('actions', [a], 'network error');
        result.offline = true;
        break;
      }
      if (res.ok) {
        await db.delete('actions', a.id!);
        const trip = (await res.json()) as { status: string; actualDistanceKm: string };
        last.trips[a.tripId] = { status: trip.status, actualDistanceKm: trip.actualDistanceKm };
        result.sentActions += 1;
      } else if (res.status === 401) {
        result.unauthorized = true;
        break;
      } else if (res.status >= 500 || res.status === 429 || res.status === 408) {
        await retryLater('actions', [a], await errorText(res));
        blocked.add(a.tripId);
      } else {
        await markFailed('actions', [a], await errorText(res));
        blocked.add(a.tripId);
      }
    }
  }

  if (result.sentPoints || result.sentActions) {
    last.at = now();
    const prev = await db.get('meta', 'lastSync') as LastSync | undefined;
    await setMeta('lastSync', { at: last.at, trips: { ...prev?.trips, ...last.trips } });
  }
  queueEvents.dispatchEvent(new Event('change'));
  return result;
}
