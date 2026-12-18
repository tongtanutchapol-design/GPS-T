// Offline queue in IndexedDB. Every GPS point is written here FIRST, then uploaded; an item is only
// deleted after the server acknowledges it. Shared by the app and the service worker.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';

export type QueueState = 'pending' | 'failed';
export type TripActionType = 'pause' | 'resume' | 'stop' | 'cancel';

export interface QueuedPoint {
  clientPointId: string; // UUID: idempotency key on the server
  tripId: number;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  recordedAt: string;
  segmentStart: boolean;
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

export interface QueuedAction {
  id?: number;
  tripId: number;
  type: TripActionType;
  at: string; // when the user pressed the button (server clamps it)
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError?: string;
}

interface Schema extends DBSchema {
  points: { key: string; value: QueuedPoint; indexes: { byState: QueueState; byTrip: number } };
  actions: { key: number; value: QueuedAction; indexes: { byState: QueueState } };
  meta: { key: string; value: unknown };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;
export function getDb() {
  dbp ??= openDB<Schema>('mileage-tracker', 1, {
    upgrade(db) {
      const points = db.createObjectStore('points', { keyPath: 'clientPointId' });
      points.createIndex('byState', 'state');
      points.createIndex('byTrip', 'tripId');
      db.createObjectStore('actions', { keyPath: 'id', autoIncrement: true }).createIndex('byState', 'state');
      db.createObjectStore('meta');
    },
  });
  return dbp;
}

/** Listeners (UI) are told whenever the queue changes in this context. */
export const queueEvents = new EventTarget();
const changed = () => queueEvents.dispatchEvent(new Event('change'));

export async function enqueuePoint(p: Omit<QueuedPoint, 'state' | 'attempts' | 'nextAttemptAt'>) {
  await (await getDb()).put('points', { ...p, state: 'pending', attempts: 0, nextAttemptAt: 0 });
  changed();
}

export async function enqueueAction(tripId: number, type: TripActionType, at = new Date().toISOString()) {
  await (await getDb()).add('actions', { tripId, type, at, state: 'pending', attempts: 0, nextAttemptAt: 0 });
  changed();
}

export async function queueStats() {
  const db = await getDb();
  return {
    pendingPoints: await db.countFromIndex('points', 'byState', 'pending'),
    failedPoints: await db.countFromIndex('points', 'byState', 'failed'),
    pendingActions: await db.countFromIndex('actions', 'byState', 'pending'),
    failedActions: await db.countFromIndex('actions', 'byState', 'failed'),
  };
}
export type QueueStats = Awaited<ReturnType<typeof queueStats>>;

export async function unsyncedPointsForTrip(tripId: number) {
  return (await getDb()).countFromIndex('points', 'byTrip', tripId);
}

export async function pendingActionsForTrip(tripId: number) {
  return (await (await getDb()).getAll('actions')).filter((a) => a.tripId === tripId);
}

export async function listFailed() {
  const db = await getDb();
  return { points: await db.getAllFromIndex('points', 'byState', 'failed'), actions: await db.getAllFromIndex('actions', 'byState', 'failed') };
}

/** Manual retry: everything failed goes back to pending, due now. */
export async function retryFailed() {
  const db = await getDb();
  const tx = db.transaction(['points', 'actions'], 'readwrite');
  for (const p of await tx.objectStore('points').index('byState').getAll('failed')) await tx.objectStore('points').put({ ...p, state: 'pending', attempts: 0, nextAttemptAt: 0 });
  for (const a of await tx.objectStore('actions').index('byState').getAll('failed')) await tx.objectStore('actions').put({ ...a, state: 'pending', attempts: 0, nextAttemptAt: 0 });
  await tx.done;
  changed();
}

/** Also makes pending items due immediately (e.g. the user pressed "sync now"). */
export async function makeAllDue() {
  const db = await getDb();
  const tx = db.transaction(['points', 'actions'], 'readwrite');
  for (const p of await tx.objectStore('points').index('byState').getAll('pending')) if (p.nextAttemptAt) await tx.objectStore('points').put({ ...p, nextAttemptAt: 0 });
  for (const a of await tx.objectStore('actions').index('byState').getAll('pending')) if (a.nextAttemptAt) await tx.objectStore('actions').put({ ...a, nextAttemptAt: 0 });
  await tx.done;
}

/** Only ever called after the user confirms: drops items the server refused permanently. */
export async function discardFailed() {
  const db = await getDb();
  const tx = db.transaction(['points', 'actions'], 'readwrite');
  for (const k of await tx.objectStore('points').index('byState').getAllKeys('failed')) await tx.objectStore('points').delete(k);
  for (const k of await tx.objectStore('actions').index('byState').getAllKeys('failed')) await tx.objectStore('actions').delete(k);
  await tx.done;
  changed();
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await getDb()).get('meta', key)) as T | undefined;
}
export async function setMeta(key: string, value: unknown) {
  await (await getDb()).put('meta', value, key);
  changed();
}
