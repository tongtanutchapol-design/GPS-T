// Pure GPS validation + actual-distance calculation. Re-run over the whole trip on every
// upload, so out-of-order offline batches always end with the same, deterministic result.
import { haversineMeters } from '../utils/geo.js';

export type ValidationStatus = 'ACCEPTED' | 'REJECTED' | 'FLAGGED';

export type ValidationReason =
  | 'INVALID_COORDINATES'
  | 'INVALID_TIMESTAMP'
  | 'DUPLICATE_TIMESTAMP'
  | 'LOW_ACCURACY'
  | 'BELOW_MIN_DISTANCE'
  | 'GPS_DRIFT'
  | 'IMPLAUSIBLE_SPEED';

export interface GpsSettings {
  minAccuracyM: number;
  minDistanceM: number;
  maxSpeedKmh: number;
  maxGapSeconds: number;
}

export const DEFAULT_GPS_SETTINGS: GpsSettings = { minAccuracyM: 30, minDistanceM: 5, maxSpeedKmh: 160, maxGapSeconds: 120 };

/** Allowed client/server clock difference when checking timestamps against the trip window. */
export const CLOCK_SKEW_MS = 5 * 60 * 1000;
/** Consecutive speed-flagged points after which the anchor is assumed bad and a new segment starts. */
const SPEED_STRIKES_TO_RESET = 3;

export interface TrackPoint {
  clientPointId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number | null; // m/s
  recordedAt: Date;
  /** Client marks the first point of each GPS watch session (start, resume, app reopen). */
  segmentStart: boolean;
}

export interface TripWindow {
  start: Date;
  end: Date | null;
  now: Date;
}

export interface PointResult {
  clientPointId: string;
  status: ValidationStatus;
  reason: ValidationReason | null;
  segmentNo: number | null;
  distanceM: number; // contribution to actual distance
}

export interface TrackResult {
  results: PointResult[]; // in chronological order
  totalDistanceM: number;
  segments: number;
  firstAccepted: TrackPoint | null;
  lastAccepted: TrackPoint | null;
}

function validCoordinates(p: TrackPoint): boolean {
  return (
    Number.isFinite(p.latitude) &&
    Number.isFinite(p.longitude) &&
    Math.abs(p.latitude) <= 90 &&
    Math.abs(p.longitude) <= 180 &&
    !(p.latitude === 0 && p.longitude === 0) // "null island" = no fix
  );
}

export function sortPoints<T extends TrackPoint>(points: T[]): T[] {
  return [...points].sort(
    (a, b) => a.recordedAt.getTime() - b.recordedAt.getTime() || a.clientPointId.localeCompare(b.clientPointId),
  );
}

export function validateTrack(points: TrackPoint[], settings: GpsSettings, window: TripWindow): TrackResult {
  const sorted = sortPoints(points);
  const minTime = window.start.getTime() - CLOCK_SKEW_MS;
  const maxTime = (window.end ?? window.now).getTime() + CLOCK_SKEW_MS;
  const maxSpeedMs = settings.maxSpeedKmh / 3.6;

  const results: PointResult[] = [];
  let anchor: TrackPoint | null = null; // last ACCEPTED point of the current segment
  let heartbeat: TrackPoint | null = null; // last point with a usable fix (proves GPS was alive)
  let segmentNo = 0;
  let speedStrikes = 0;
  let total = 0;
  let firstAccepted: TrackPoint | null = null;

  const push = (p: TrackPoint, status: ValidationStatus, reason: ValidationReason | null, distanceM = 0) => {
    results.push({ clientPointId: p.clientPointId, status, reason, segmentNo: status === 'ACCEPTED' ? segmentNo : null, distanceM });
  };
  const startSegment = (p: TrackPoint) => {
    segmentNo += 1;
    anchor = p;
    speedStrikes = 0;
    firstAccepted ??= p;
    push(p, 'ACCEPTED', null);
  };

  for (const p of sorted) {
    const t = p.recordedAt.getTime();
    if (!validCoordinates(p)) { push(p, 'REJECTED', 'INVALID_COORDINATES'); continue; }
    if (!Number.isFinite(t) || t < minTime || t > maxTime) { push(p, 'REJECTED', 'INVALID_TIMESTAMP'); continue; }
    if (heartbeat && t === heartbeat.recordedAt.getTime()) { push(p, 'REJECTED', 'DUPLICATE_TIMESTAMP'); continue; }
    if (!(p.accuracy >= 0) || p.accuracy > settings.minAccuracyM) { push(p, 'REJECTED', 'LOW_ACCURACY'); continue; }

    // Never join points across a GPS gap, a pause/resume, or an app restart.
    const gap = heartbeat ? (t - heartbeat.recordedAt.getTime()) / 1000 : Infinity;
    heartbeat = p;
    const a = anchor as TrackPoint | null;
    if (!a || p.segmentStart || gap > settings.maxGapSeconds) { startSegment(p); continue; }

    const d = haversineMeters(a, p);
    if (d < settings.minDistanceM) { push(p, 'FLAGGED', 'BELOW_MIN_DISTANCE'); continue; }
    // Movement inside the fix's own error radius, with no reported motion, is drift.
    if (d < Math.max(a.accuracy, p.accuracy) && !((p.speed ?? 0) >= 1)) { push(p, 'FLAGGED', 'GPS_DRIFT'); continue; }

    const dt = (t - a.recordedAt.getTime()) / 1000;
    if (d / dt > maxSpeedMs) {
      speedStrikes += 1;
      // Several "impossible" jumps in a row mean the anchor itself was bad: restart without adding the jump.
      if (speedStrikes >= SPEED_STRIKES_TO_RESET) startSegment(p);
      else push(p, 'FLAGGED', 'IMPLAUSIBLE_SPEED');
      continue;
    }

    speedStrikes = 0;
    total += d;
    anchor = p;
    push(p, 'ACCEPTED', null, d);
  }

  return { results, totalDistanceM: total, segments: segmentNo, firstAccepted, lastAccepted: anchor };
}
