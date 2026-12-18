// GPS tracker: a singleton outside React, so changing pages never stops tracking.
// The browser/OS decides how often positions arrive; we store at most one point every MIN_INTERVAL_MS.
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { BackgroundGeolocationPlugin, Location } from '@capacitor-community/background-geolocation';
import { enqueuePoint, getMeta, setMeta } from './queue';
import { flushQueue, type SyncResult } from './sync';

const MIN_INTERVAL_MS = 5000; // target 5-10 s per point when the device delivers that often
const SYNC_EVERY_MS = 15_000;
const GEO_OPTIONS: PositionOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 };

/** Running inside the Android app: GPS comes from a foreground service and keeps going with the screen off. */
export const nativeGps = Capacitor.isNativePlatform();
const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');

export type Permission = PermissionState | 'unsupported' | 'unknown';

export interface Fix { latitude: number; longitude: number; accuracy: number; speed: number | null; heading: number | null; at: number }

const optional = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) || v < 0 ? null : v);

export const fixFromBrowser = (pos: GeolocationPosition): Fix => ({
  latitude: pos.coords.latitude,
  longitude: pos.coords.longitude,
  accuracy: pos.coords.accuracy,
  speed: optional(pos.coords.speed),
  heading: optional(pos.coords.heading),
  at: pos.timestamp,
});

export const fixFromNative = (l: Location): Fix => ({
  latitude: l.latitude,
  longitude: l.longitude,
  accuracy: l.accuracy,
  speed: optional(l.speed),
  heading: optional(l.bearing),
  at: l.time ?? Date.now(),
});

export interface TrackerState {
  tripId: number | null;
  watching: boolean;
  permission: Permission;
  lastFix: Fix | null;
  lastSavedAt: number | null;
  savedThisSession: number;
  error: string | null;
  wakeLock: boolean;
  lastSync: SyncResult & { at: number } | null;
  online: boolean;
}

let state: TrackerState = {
  tripId: null,
  watching: false,
  permission: 'unknown',
  lastFix: null,
  lastSavedAt: null,
  savedThisSession: 0,
  error: null,
  wakeLock: false,
  lastSync: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
};
const listeners = new Set<() => void>();
const set = (patch: Partial<TrackerState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const tracker = {
  getState: () => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  start,
  stop,
  syncNow,
  refreshPermission,
};

let stopGps: (() => void) | null = null;
let segmentStart = true;
let syncTimer: ReturnType<typeof setInterval> | null = null;
let wakeLock: WakeLockSentinel | null = null;

const GEO_ERRORS: Record<number, string> = {
  1: 'ไม่ได้รับอนุญาตให้ใช้ตำแหน่ง (เปิดสิทธิ์ Location ในการตั้งค่า)',
  2: 'หาตำแหน่งไม่ได้ (สัญญาณ GPS อ่อน)',
  3: 'GPS ไม่ตอบสนองภายใน 15 วินาที',
};

async function refreshPermission(): Promise<Permission> {
  if (nativeGps) return state.permission; // the WebView's answer is not Android's: known after the first fix or refusal
  if (!('geolocation' in navigator)) {
    set({ permission: 'unsupported' });
    return 'unsupported';
  }
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    status.onchange = () => set({ permission: status.state });
    set({ permission: status.state });
    return status.state;
  } catch {
    return state.permission; // Safari < 16 has no Permissions API for geolocation
  }
}

async function requestWakeLock() {
  try {
    wakeLock = await navigator.wakeLock?.request('screen');
    set({ wakeLock: Boolean(wakeLock) });
    wakeLock?.addEventListener('release', () => set({ wakeLock: false }));
  } catch {
    set({ wakeLock: false }); // not supported or denied: tracking still works while the screen is on
  }
}

async function onFix(fix: Fix) {
  set({ lastFix: fix, error: null, permission: 'granted' });
  if (state.tripId === null || (state.lastSavedAt && fix.at - state.lastSavedAt < MIN_INTERVAL_MS)) return;

  const tripId = state.tripId;
  const isSegmentStart = segmentStart;
  segmentStart = false;
  set({ lastSavedAt: fix.at, savedThisSession: state.savedThisSession + 1 });
  try {
    // Saved before any upload attempt: an offline phone loses nothing.
    await enqueuePoint({
      clientPointId: crypto.randomUUID(),
      tripId,
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracy: fix.accuracy,
      speed: fix.speed,
      heading: fix.heading,
      recordedAt: new Date(fix.at).toISOString(),
      segmentStart: isSegmentStart,
    });
  } catch (err) {
    set({ error: `บันทึกจุด GPS ลงเครื่องไม่สำเร็จ: ${(err as Error).message}` });
  }
}

function onError(err: GeolocationPositionError) {
  set({ error: GEO_ERRORS[err.code] ?? err.message, ...(err.code === 1 ? { permission: 'denied' as const } : {}) });
}

/** Starts the GPS source; returns the function that stops it. */
function watchGps(): () => void {
  if (!nativeGps) {
    const id = navigator.geolocation.watchPosition((p) => void onFix(fixFromBrowser(p)), onError, GEO_OPTIONS);
    return () => navigator.geolocation.clearWatch(id);
  }
  let id: string | null = null;
  let stopped = false;
  BackgroundGeolocation.addWatcher(
    // backgroundMessage = keep delivering with the screen off (Android shows this as a notification).
    { backgroundTitle: 'กำลังบันทึกทริป', backgroundMessage: 'Mileage Tracker ใช้ GPS อยู่ แม้ปิดหน้าจอ', requestPermissions: true, stale: false },
    (location, err) => {
      if (err) {
        set(err.code === 'NOT_AUTHORIZED' ? { error: GEO_ERRORS[1], permission: 'denied' } : { error: err.message });
      } else if (location?.simulated) {
        set({ error: 'ตรวจพบตำแหน่งจำลอง (Mock location) จุดนี้ไม่ถูกบันทึก' });
      } else if (location) {
        void onFix(fixFromNative(location));
      }
    },
  ).then(
    (wid) => { if (stopped) void BackgroundGeolocation.removeWatcher({ id: wid }); else id = wid; },
    (e: Error) => set({ error: `เปิด GPS ไม่สำเร็จ: ${e.message}` }),
  );
  return () => {
    stopped = true;
    if (id) void BackgroundGeolocation.removeWatcher({ id });
  };
}

/** Starts (or continues) recording a trip. The first fix of every watch is a new segment, so time
 *  without GPS (pause, app closed, reload) is never bridged with distance. */
async function start(tripId: number) {
  if (state.watching && state.tripId === tripId) return;
  if (!nativeGps && !('geolocation' in navigator)) {
    set({ permission: 'unsupported', error: 'อุปกรณ์นี้ไม่รองรับ GPS ผ่านเบราว์เซอร์' });
    return;
  }
  stopWatch();
  segmentStart = true;
  set({ tripId, watching: true, error: null, lastSavedAt: null, savedThisSession: 0 });
  await setMeta('tracking', { tripId, since: Date.now() });
  stopGps = watchGps();
  syncTimer = setInterval(() => void syncNow(), SYNC_EVERY_MS);
  if (!nativeGps) await requestWakeLock(); // the app records with the screen off; the browser needs it kept on
}

function stopWatch() {
  stopGps?.();
  if (syncTimer) clearInterval(syncTimer);
  stopGps = null;
  syncTimer = null;
  void wakeLock?.release().catch(() => {});
  wakeLock = null;
}

async function stop() {
  stopWatch();
  set({ watching: false, tripId: null, wakeLock: false });
  await setMeta('tracking', null);
}

async function syncNow() {
  const r = await flushQueue({ isTracking: (id) => state.watching && state.tripId === id });
  set({ lastSync: { ...r, at: Date.now() } });
  // Chromium: let the service worker finish the upload later even if this page is closed.
  if (r.offline) await registerBackgroundSync();
  return r;
}

async function registerBackgroundSync() {
  if (nativeGps) return; // no service worker in the app (its "ready" would never resolve)
  try {
    const reg = (await navigator.serviceWorker?.ready) as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } };
    await reg?.sync?.register('mileage-sync');
  } catch {
    // Not supported (iOS Safari, Firefox): the app retries whenever it is open and online.
  }
}

/** What the tracker remembers across reloads: a trip that was being tracked when the app closed. */
export const lastTrackedTrip = () => getMeta<{ tripId: number; since: number } | null>('tracking');

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    set({ online: true });
    void syncNow();
  });
  window.addEventListener('offline', () => set({ online: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (state.watching && !wakeLock && !nativeGps) void requestWakeLock(); // wake locks are dropped when hidden
    void syncNow();
  });
}
