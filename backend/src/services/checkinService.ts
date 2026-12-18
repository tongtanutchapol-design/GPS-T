import { pool, query, queryOne, exec, type Row } from '../db/pool.js';
import { notFound } from '../utils/errors.js';

export interface CheckinInput {
  tripId?: number;
  locationName: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
  note?: string;
  checkedInAt?: Date;
}

const toCheckin = (r: Row) => ({
  id: Number(r.id),
  tripId: r.trip_id === null ? null : Number(r.trip_id),
  locationName: r.location_name,
  latitude: Number(r.latitude),
  longitude: Number(r.longitude),
  accuracy: r.accuracy === null ? null : Number(r.accuracy),
  note: r.note,
  checkedInAt: r.checked_in_at,
});

export async function createCheckin(userId: number, c: CheckinInput) {
  if (c.tripId && !(await queryOne(pool, 'SELECT id FROM trips WHERE id = ? AND user_id = ?', [c.tripId, userId]))) throw notFound('Trip');
  const res = await exec(
    pool,
    'INSERT INTO checkins (user_id, trip_id, location_name, latitude, longitude, accuracy, note, checked_in_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [userId, c.tripId ?? null, c.locationName, c.latitude, c.longitude, c.accuracy ?? null, c.note ?? null, c.checkedInAt ?? new Date()],
  );
  return toCheckin((await queryOne(pool, 'SELECT * FROM checkins WHERE id = ?', [res.insertId]))!);
}

export async function listCheckins(userId: number, page: number, pageSize: number, tripId?: number) {
  if (tripId && !(await queryOne(pool, 'SELECT id FROM trips WHERE id = ? AND user_id = ?', [tripId, userId]))) throw notFound('Trip');
  const where = tripId ? 'user_id = ? AND trip_id = ?' : 'user_id = ?';
  const params = tripId ? [userId, tripId] : [userId];
  const total = await queryOne(pool, `SELECT COUNT(*) AS n FROM checkins WHERE ${where}`, params);
  const rows = await query(pool, `SELECT * FROM checkins WHERE ${where} ORDER BY checked_in_at DESC LIMIT ? OFFSET ?`, [
    ...params,
    pageSize,
    (page - 1) * pageSize,
  ]);
  return { data: rows.map(toCheckin), pagination: { page, pageSize, total: Number(total?.n) } };
}
