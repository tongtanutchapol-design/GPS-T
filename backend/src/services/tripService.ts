import type { PoolConnection } from 'mysql2/promise';
import { env } from '../config/env.js';
import { pool, query, queryOne, exec, withTransaction, type Db, type Row } from '../db/pool.js';
import { AppError, conflict, notFound, badRequest } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { metersToKm } from '../utils/money.js';
import { validateTrack, type TrackPoint } from './gpsValidation.js';
import { getGpsSettings } from './settingsService.js';
import { nextStatus, type TripAction, type TripStatus } from './tripStateMachine.js';
import { nearestRoadName, route } from './osrmService.js';
import { longdoPlaceName } from './longdoService.js';
import { refreshDraftExpense } from './expenseService.js';
import { notifyTripFinished } from './lineService.js';

export interface IncomingPoint extends TrackPoint {
  heading: number | null;
}

export interface TripFilters {
  from?: string; // YYYY-MM-DD, local (APP_TZ_OFFSET)
  to?: string;
  vehicleId?: number;
  status?: TripStatus;
  q?: string;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export const toTrip = (r: Row) => ({
  id: Number(r.id),
  tripNumber: r.trip_number,
  vehicleId: Number(r.vehicle_id),
  vehicleName: r.vehicle_name ?? null,
  licensePlate: r.license_plate ?? null,
  purpose: r.purpose,
  status: r.status as TripStatus,
  startTime: r.start_time,
  endTime: r.end_time,
  startLocation: r.start_latitude == null ? null : { latitude: Number(r.start_latitude), longitude: Number(r.start_longitude), name: r.start_location_name as string | null },
  endLocation: r.end_latitude == null ? null : { latitude: Number(r.end_latitude), longitude: Number(r.end_longitude), name: r.end_location_name as string | null },
  actualDistanceKm: r.actual_distance_km as string,
  estimatedDistanceKm: (r.estimated_distance_km ?? null) as string | null,
  totalDurationSeconds: num(r.total_duration_seconds),
  pausedSeconds: Number(r.paused_seconds),
  pausedAt: r.paused_at,
  lastPointAt: r.last_point_at,
  expense: r.expense_id ? { id: Number(r.expense_id), status: r.expense_status, totalAmount: r.expense_amount as string } : null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const TRIP_SELECT = `SELECT t.*, v.vehicle_name, v.license_plate, e.id AS expense_id, e.status AS expense_status, e.total_amount AS expense_amount
  FROM trips t JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN expenses e ON e.trip_id = t.id`;

/** Local calendar date (YYYY-MM-DD at APP_TZ_OFFSET) to a UTC Date. */
export function localDateToUtc(date: string, endOfDay = false): Date {
  const d = new Date(`${date}T00:00:00.000${env.APP_TZ_OFFSET}`);
  if (Number.isNaN(d.getTime())) throw badRequest('INVALID_DATE', `Invalid date: ${date}`);
  return endOfDay ? new Date(d.getTime() + 86_400_000) : d;
}

export function tripWhere(userId: number, f: TripFilters, alias = 't') {
  const where = [`${alias}.user_id = ?`];
  const params: unknown[] = [userId];
  if (f.from) { where.push(`${alias}.start_time >= ?`); params.push(localDateToUtc(f.from)); }
  if (f.to) { where.push(`${alias}.start_time < ?`); params.push(localDateToUtc(f.to, true)); }
  if (f.vehicleId) { where.push(`${alias}.vehicle_id = ?`); params.push(f.vehicleId); }
  if (f.status) { where.push(`${alias}.status = ?`); params.push(f.status); }
  if (f.q) { where.push(`${alias}.trip_number LIKE ?`); params.push(`%${f.q.replace(/[%_\\]/g, '\\$&')}%`); }
  return { sql: where.join(' AND '), params };
}

export async function listTrips(userId: number, f: TripFilters, page: number, pageSize: number) {
  const w = tripWhere(userId, f);
  const total = await queryOne(pool, `SELECT COUNT(*) AS n FROM trips t WHERE ${w.sql}`, w.params);
  const rows = await query(pool, `${TRIP_SELECT} WHERE ${w.sql} ORDER BY t.start_time DESC LIMIT ? OFFSET ?`, [
    ...w.params,
    pageSize,
    (page - 1) * pageSize,
  ]);
  return { data: rows.map(toTrip), pagination: { page, pageSize, total: Number(total?.n) } };
}

export async function getTrip(userId: number, tripId: number, db: Db = pool) {
  const row = await queryOne(db, `${TRIP_SELECT} WHERE t.id = ? AND t.user_id = ?`, [tripId, userId]);
  if (!row) throw notFound('Trip');
  return toTrip(row);
}

export async function getActiveTrip(userId: number) {
  const row = await queryOne(pool, `${TRIP_SELECT} WHERE t.user_id = ? AND t.active_lock = 1`, [userId]);
  return row ? toTrip(row) : null;
}

async function lockTrip(conn: PoolConnection, userId: number, tripId: number): Promise<Row> {
  const row = await queryOne(conn, 'SELECT * FROM trips WHERE id = ? AND user_id = ? FOR UPDATE', [tripId, userId]);
  if (!row) throw notFound('Trip');
  return row;
}

export async function startTrip(userId: number, input: { vehicleId: number; purpose: string }) {
  const id = await withTransaction(async (conn) => {
    const vehicle = await queryOne(conn, 'SELECT id FROM vehicles WHERE id = ? AND user_id = ? AND deleted_at IS NULL AND is_active = 1', [
      input.vehicleId,
      userId,
    ]);
    if (!vehicle) throw notFound('Vehicle');
    let insertId: number;
    try {
      ({ insertId } = await exec(
        conn,
        `INSERT INTO trips (user_id, vehicle_id, trip_number, purpose, start_time, last_activity_at, status)
         VALUES (?, ?, UUID(), ?, NOW(3), NOW(3), 'RECORDING')`,
        [userId, input.vehicleId, input.purpose],
      ));
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
        const active = await queryOne(conn, 'SELECT id FROM trips WHERE user_id = ? AND active_lock = 1', [userId]);
        throw conflict('ACTIVE_TRIP_EXISTS', 'You already have an active trip', { tripId: Number(active?.id) });
      }
      throw err;
    }
    await exec(
      conn,
      `UPDATE trips SET trip_number = CONCAT('TRP-', DATE_FORMAT(CONVERT_TZ(start_time, '+00:00', ?), '%Y%m%d'), '-', LPAD(id, 6, '0')) WHERE id = ?`,
      [env.APP_TZ_OFFSET, insertId],
    );
    return insertId;
  });
  return getTrip(userId, id);
}

/**
 * Re-validates every point of the trip (plus `incoming`), stores new points and any status
 * changes, and updates the trip's actual distance. Runs inside the caller's transaction with
 * the trip row locked. The server never trusts a client-side distance.
 */
async function recomputeTrack(conn: PoolConnection, trip: Row, status: TripStatus, endTime: Date | null, incoming: IncomingPoint[] = []) {
  const existing = await query(conn, 'SELECT * FROM trip_locations WHERE trip_id = ?', [trip.id]);
  const known = new Set(existing.map((r) => r.client_point_id as string));
  const fresh = [...new Map(incoming.filter((p) => !known.has(p.clientPointId)).map((p) => [p.clientPointId, p])).values()];

  const points: TrackPoint[] = [
    ...existing.map((r) => ({
      clientPointId: r.client_point_id,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      accuracy: Number(r.accuracy),
      speed: num(r.speed),
      recordedAt: r.recorded_at as Date,
      segmentStart: Boolean(r.segment_start),
    })),
    ...fresh,
  ];
  const result = validateTrack(points, await getGpsSettings(conn), { start: trip.start_time, end: endTime, now: new Date() });
  const byId = new Map(result.results.map((r) => [r.clientPointId, r]));

  if (fresh.length) {
    await conn.query(
      `INSERT INTO trip_locations (trip_id, client_point_id, latitude, longitude, accuracy, speed, heading, recorded_at,
        segment_start, validation_status, rejection_reason, segment_no, distance_from_prev_m) VALUES ?`,
      [
        fresh.map((p) => {
          const r = byId.get(p.clientPointId)!;
          return [trip.id, p.clientPointId, p.latitude, p.longitude, p.accuracy, p.speed, p.heading, p.recordedAt,
            p.segmentStart, r.status, r.reason, r.segmentNo, r.distanceM.toFixed(2)];
        }),
      ],
    );
  }
  // Out-of-order uploads can change the verdict on points already stored.
  for (const row of existing) {
    const r = byId.get(row.client_point_id)!;
    const d = r.distanceM.toFixed(2);
    if (r.status !== row.validation_status || r.reason !== row.rejection_reason || r.segmentNo !== num(row.segment_no) || d !== String(row.distance_from_prev_m)) {
      await exec(conn, 'UPDATE trip_locations SET validation_status = ?, rejection_reason = ?, segment_no = ?, distance_from_prev_m = ? WHERE id = ?', [
        r.status, r.reason, r.segmentNo, d, row.id,
      ]);
    }
  }

  const timed = points.filter((p) => byId.get(p.clientPointId)!.reason !== 'INVALID_TIMESTAMP');
  const lastPointAt = timed.length ? new Date(Math.max(...timed.map((p) => p.recordedAt.getTime()))) : null;
  const first = result.firstAccepted;
  const last = status === 'COMPLETED' || status === 'CANCELLED' ? result.lastAccepted : null;
  const distanceKm = metersToKm(result.totalDistanceM);
  await exec(
    conn,
    `UPDATE trips SET actual_distance_km = ?, last_point_at = ?, start_latitude = ?, start_longitude = ?, end_latitude = ?, end_longitude = ? WHERE id = ?`,
    [distanceKm, lastPointAt, first?.latitude ?? null, first?.longitude ?? null, last?.latitude ?? null, last?.longitude ?? null, trip.id],
  );
  await refreshDraftExpense(conn, Number(trip.id), Number(trip.user_id), distanceKm);

  const summary = { accepted: 0, rejected: 0, flagged: 0 };
  for (const p of fresh) summary[byId.get(p.clientPointId)!.status.toLowerCase() as keyof typeof summary] += 1;
  return { distanceKm, summary, startFound: trip.start_latitude == null && first !== null };
}

export async function uploadLocations(userId: number, tripId: number, points: IncomingPoint[], tracking: boolean) {
  const out = await withTransaction(async (conn) => {
    const trip = await lockTrip(conn, userId, tripId);
    let status = trip.status as TripStatus;
    // A client that is still tracking brings an INTERRUPTED trip back to RECORDING.
    if (tracking && status === 'INTERRUPTED') status = 'RECORDING';
    if (tracking) await exec(conn, 'UPDATE trips SET status = ?, last_activity_at = NOW(3) WHERE id = ?', [status, tripId]);
    // Retention already deleted this trip's points: its distance is final, late points are not stored.
    if (trip.locations_purged_at) return { status, distanceKm: trip.actual_distance_km as string, summary: { accepted: 0, rejected: 0, flagged: 0 }, startFound: false };
    const r = await recomputeTrack(conn, trip, status, trip.end_time, points);
    return { status, ...r };
  });
  if (out.startFound) void fillLocationNames(tripId); // once, not on every batch
  return {
    // Every point in the request is now stored (new or already known): the client may delete them all.
    ackedIds: [...new Set(points.map((p) => p.clientPointId))],
    summary: out.summary,
    trip: { id: tripId, status: out.status, actualDistanceKm: out.distanceKm },
  };
}

export async function transitionTrip(userId: number, tripId: number, action: Exclude<TripAction, 'interrupt'>, at?: Date) {
  await withTransaction(async (conn) => {
    const trip = await lockTrip(conn, userId, tripId);
    let next: TripStatus | null;
    try {
      next = nextStatus(trip.status, action);
    } catch (err) {
      throw conflict('INVALID_TRANSITION', (err as Error).message, { status: trip.status });
    }
    if (next === null) return; // replayed offline action: already applied

    // Queued offline actions carry the client's time; keep it inside [start or pause, now].
    const now = Date.now();
    const floor = Math.max(trip.start_time.getTime(), trip.paused_at?.getTime() ?? 0);
    const when = new Date(Math.min(now, Math.max(floor, at?.getTime() ?? now)));
    const pausedAdd = trip.paused_at ? Math.round((when.getTime() - trip.paused_at.getTime()) / 1000) : 0;

    if (action === 'pause') {
      await exec(conn, 'UPDATE trips SET status = ?, paused_at = ? WHERE id = ?', [next, when, tripId]);
    } else if (action === 'resume') {
      await exec(conn, 'UPDATE trips SET status = ?, paused_at = NULL, paused_seconds = paused_seconds + ?, last_activity_at = NOW(3) WHERE id = ?', [
        next, pausedAdd, tripId,
      ]);
    } else {
      const paused = Number(trip.paused_seconds) + pausedAdd;
      const duration = Math.max(0, Math.round((when.getTime() - trip.start_time.getTime()) / 1000) - paused);
      await exec(conn, 'UPDATE trips SET status = ?, end_time = ?, paused_at = NULL, paused_seconds = ?, total_duration_seconds = ? WHERE id = ?', [
        next, when, paused, duration, tripId,
      ]);
      await recomputeTrack(conn, trip, next, when);
    }
  });
  if (action === 'stop') void fillLocationNames(tripId).then(() => notifyTripFinished(tripId)); // the summary shows the names
  return getTrip(userId, tripId);
}

/** Best effort: start/end names from Longdo (if a key is set), else the nearest road from OSRM. Never fails the caller. */
async function fillLocationNames(tripId: number) {
  try {
    const t = await queryOne(pool, 'SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!t) return;
    for (const side of ['start', 'end'] as const) {
      if (t[`${side}_latitude`] == null || t[`${side}_location_name`]) continue;
      const p = { latitude: Number(t[`${side}_latitude`]), longitude: Number(t[`${side}_longitude`]) };
      const name = (await longdoPlaceName(p)) ?? (await nearestRoadName(p));
      if (name) await exec(pool, `UPDATE trips SET ${side}_location_name = ? WHERE id = ?`, [name, tripId]);
    }
  } catch (err) {
    logger.warn({ tripId, err: (err as Error).message }, 'location name lookup failed');
  }
}

export async function getTrack(userId: number, tripId: number) {
  const trip = await getTrip(userId, tripId);
  const rows = await query(pool, 'SELECT * FROM trip_locations WHERE trip_id = ? ORDER BY recorded_at, client_point_id', [tripId]);
  const points = rows.map((r) => ({
    clientPointId: r.client_point_id as string,
    latitude: Number(r.latitude),
    longitude: Number(r.longitude),
    accuracy: Number(r.accuracy),
    speed: num(r.speed),
    heading: num(r.heading),
    recordedAt: r.recorded_at as Date,
    status: r.validation_status as string,
    reason: r.rejection_reason as string | null,
    segmentNo: num(r.segment_no),
    distanceM: Number(r.distance_from_prev_m),
  }));

  const segments: { segmentNo: number; startAt: Date; endAt: Date; distanceM: number; points: number }[] = [];
  for (const p of points) {
    if (p.segmentNo === null) continue;
    let s = segments.find((x) => x.segmentNo === p.segmentNo);
    if (!s) segments.push((s = { segmentNo: p.segmentNo, startAt: p.recordedAt, endAt: p.recordedAt, distanceM: 0, points: 0 }));
    s.endAt = p.recordedAt;
    s.distanceM += p.distanceM;
    s.points += 1;
  }
  // Time between segments had no usable GPS: shown as missing, never filled in.
  const gaps = segments.slice(1).map((s, i) => ({
    from: segments[i].endAt,
    to: s.startAt,
    seconds: Math.round((s.startAt.getTime() - segments[i].endAt.getTime()) / 1000),
  }));
  const stats = { total: points.length, accepted: 0, rejected: 0, flagged: 0 };
  for (const p of points) stats[p.status.toLowerCase() as 'accepted'] += 1;

  const est = await queryOne(pool, 'SELECT estimated_route_geojson FROM trips WHERE id = ?', [tripId]);
  return { trip, points, segments, gaps, stats, estimatedRoute: est?.estimated_route_geojson ?? null };
}

export async function estimateRoute(
  userId: number,
  tripId: number,
  input: { destination?: { latitude: number; longitude: number }; waypoints?: { latitude: number; longitude: number }[] },
) {
  const trip = await getTrip(userId, tripId);
  const lastAccepted = await queryOne(
    pool,
    "SELECT latitude, longitude FROM trip_locations WHERE trip_id = ? AND validation_status = 'ACCEPTED' ORDER BY recorded_at DESC LIMIT 1",
    [tripId],
  );
  const start = trip.startLocation;
  const end = input.destination ?? trip.endLocation ?? (lastAccepted ? { latitude: Number(lastAccepted.latitude), longitude: Number(lastAccepted.longitude) } : null);
  if (!start || !end) throw new AppError(422, 'NO_GPS_POINTS', 'The trip has no accepted GPS points to route from yet');

  const r = await route([start, ...(input.waypoints ?? []), end]);
  const km = metersToKm(r.distanceM);
  await exec(pool, 'UPDATE trips SET estimated_distance_km = ?, estimated_route_geojson = ? WHERE id = ?', [km, JSON.stringify(r.geometry), tripId]);
  return {
    estimatedDistanceKm: km,
    estimatedDurationSeconds: Math.round(r.durationS),
    geometry: r.geometry,
    actualDistanceKm: trip.actualDistanceKm,
    note: 'Estimated by OSRM road routing. Not used for expense calculation.',
  };
}

/** Background job: RECORDING trips with no client activity become INTERRUPTED. Returns those trips. */
export async function markInterruptedTrips(afterSeconds: number): Promise<Row[]> {
  return withTransaction(async (conn) => {
    const trips = await query(
      conn,
      "SELECT * FROM trips WHERE status = 'RECORDING' AND last_activity_at < NOW(3) - INTERVAL ? SECOND FOR UPDATE",
      [afterSeconds],
    );
    if (trips.length) await exec(conn, "UPDATE trips SET status = 'INTERRUPTED' WHERE id IN (?)", [trips.map((t) => t.id)]);
    return trips;
  });
}

/** Background job: unfinished trips older than `hours`, each returned once (for the "forgot to stop?" reminder). */
export async function markLongTrips(hours: number): Promise<Row[]> {
  return withTransaction(async (conn) => {
    const trips = await query(
      conn,
      `SELECT * FROM trips WHERE status IN ('RECORDING','PAUSED','INTERRUPTED') AND long_trip_notified_at IS NULL
       AND start_time < NOW(3) - INTERVAL ? HOUR FOR UPDATE`,
      [hours],
    );
    if (trips.length) await exec(conn, 'UPDATE trips SET long_trip_notified_at = NOW(3) WHERE id IN (?)', [trips.map((t) => t.id)]);
    return trips;
  });
}

/** Background job: GPS retention. Distances on trips stay; raw points of old finished trips go. */
export async function purgeOldLocations(days: number): Promise<number> {
  if (days <= 0) return 0;
  return withTransaction(async (conn) => {
    await exec(
      conn,
      `UPDATE trips SET locations_purged_at = NOW(3)
       WHERE status IN ('COMPLETED','CANCELLED') AND end_time < NOW(3) - INTERVAL ? DAY AND locations_purged_at IS NULL`,
      [days],
    );
    const res = await exec(conn, 'DELETE tl FROM trip_locations tl JOIN trips t ON t.id = tl.trip_id WHERE t.locations_purged_at IS NOT NULL');
    return res.affectedRows;
  });
}
