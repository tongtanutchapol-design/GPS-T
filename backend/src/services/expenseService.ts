import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import type { PoolConnection } from 'mysql2/promise';
import { env } from '../config/env.js';
import { pool, query, queryOne, exec, withTransaction, type Db, type Row } from '../db/pool.js';
import { AppError, conflict, notFound } from '../utils/errors.js';
import { calcExpenseAmount } from '../utils/money.js';

export type ExpenseStatus = 'DRAFT' | 'RECORDED' | 'CANCELLED';

const toExpense = (r: Row) => ({
  id: Number(r.id),
  tripId: Number(r.trip_id),
  tripNumber: r.trip_number ?? null,
  tripStartTime: r.trip_start_time ?? null,
  tripActualDistanceKm: (r.trip_actual_distance_km ?? null) as string | null,
  vehicleName: r.vehicle_name ?? null,
  mileageRateId: Number(r.mileage_rate_id),
  actualDistanceKm: r.actual_distance_km as string,
  ratePerKm: r.rate_per_km as string,
  totalAmount: r.total_amount as string,
  currency: r.currency as string,
  status: r.status as ExpenseStatus,
  note: r.note as string | null,
  recordedAt: r.recorded_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const EXPENSE_SELECT = `SELECT e.*, t.trip_number, t.start_time AS trip_start_time, t.actual_distance_km AS trip_actual_distance_km, v.vehicle_name
  FROM expenses e JOIN trips t ON t.id = e.trip_id JOIN vehicles v ON v.id = t.vehicle_id`;

const snapshot = (r: Row) => ({
  status: r.status,
  actualDistanceKm: r.actual_distance_km,
  ratePerKm: r.rate_per_km,
  totalAmount: r.total_amount,
  mileageRateId: Number(r.mileage_rate_id),
  note: r.note ?? null,
});

async function audit(db: Db, expenseId: number, userId: number, action: string, oldValue: unknown, newValue: unknown) {
  await exec(db, 'INSERT INTO expense_audit_logs (expense_id, user_id, action, old_value, new_value) VALUES (?, ?, ?, ?, ?)', [
    expenseId,
    userId,
    action,
    oldValue === null ? null : JSON.stringify(oldValue),
    newValue === null ? null : JSON.stringify(newValue),
  ]);
}

async function lockExpense(conn: PoolConnection, userId: number, id: number): Promise<Row> {
  const row = await queryOne(conn, 'SELECT * FROM expenses WHERE id = ? AND user_id = ? FOR UPDATE', [id, userId]);
  if (!row) throw notFound('Expense');
  return row;
}

/** The rate in force when the trip started (rate versioning: old expenses keep their rate). */
export async function rateFor(db: Db, vehicleType: string, at: Date): Promise<Row> {
  const rate = await queryOne(
    db,
    `SELECT * FROM mileage_rates WHERE vehicle_type = ? AND is_active = 1 AND effective_from <= ?
     AND (effective_to IS NULL OR effective_to > ?) ORDER BY effective_from DESC LIMIT 1`,
    [vehicleType, at, at],
  );
  if (!rate) throw new AppError(422, 'NO_RATE', `No mileage rate is configured for ${vehicleType}`);
  return rate;
}

export async function createExpense(userId: number, tripId: number) {
  const id = await withTransaction(async (conn) => {
    const trip = await queryOne(
      conn,
      'SELECT t.*, v.vehicle_type FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.id = ? AND t.user_id = ? FOR UPDATE',
      [tripId, userId],
    );
    if (!trip) throw notFound('Trip');
    if (trip.status !== 'COMPLETED') throw conflict('TRIP_NOT_COMPLETED', 'Only completed trips can have an expense');

    const rate = await rateFor(conn, trip.vehicle_type, trip.start_time);
    const values = {
      mileageRateId: Number(rate.id),
      actualDistanceKm: trip.actual_distance_km as string,
      ratePerKm: rate.rate_per_km as string,
      totalAmount: calcExpenseAmount(trip.actual_distance_km, rate.rate_per_km),
    };

    const existing = await queryOne(conn, 'SELECT * FROM expenses WHERE trip_id = ? FOR UPDATE', [tripId]);
    if (existing && existing.status !== 'CANCELLED') {
      throw conflict('EXPENSE_EXISTS', 'This trip already has an expense', { expenseId: Number(existing.id) });
    }
    if (existing) {
      // One expense per trip: a cancelled one is reopened as a fresh draft.
      await exec(
        conn,
        `UPDATE expenses SET status = 'DRAFT', mileage_rate_id = ?, actual_distance_km = ?, rate_per_km = ?, total_amount = ?, recorded_at = NULL WHERE id = ?`,
        [values.mileageRateId, values.actualDistanceKm, values.ratePerKm, values.totalAmount, existing.id],
      );
      await audit(conn, Number(existing.id), userId, 'REOPENED', snapshot(existing), { status: 'DRAFT', ...values });
      return Number(existing.id);
    }
    try {
      const res = await exec(
        conn,
        `INSERT INTO expenses (trip_id, user_id, mileage_rate_id, actual_distance_km, rate_per_km, total_amount, currency, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'DRAFT')`,
        [tripId, userId, values.mileageRateId, values.actualDistanceKm, values.ratePerKm, values.totalAmount, rate.currency],
      );
      await audit(conn, res.insertId, userId, 'CREATED', null, { status: 'DRAFT', ...values });
      return res.insertId;
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw conflict('EXPENSE_EXISTS', 'This trip already has an expense');
      throw err;
    }
  });
  return getExpense(userId, id);
}

/** Keeps a DRAFT expense in step with its trip's distance (late GPS uploads). RECORDED ones never change. */
export async function refreshDraftExpense(conn: PoolConnection, tripId: number, userId: number, distanceKm: string) {
  const e = await queryOne(conn, "SELECT * FROM expenses WHERE trip_id = ? AND status = 'DRAFT' FOR UPDATE", [tripId]);
  if (!e || e.actual_distance_km === distanceKm) return;
  const total = calcExpenseAmount(distanceKm, e.rate_per_km);
  await exec(conn, 'UPDATE expenses SET actual_distance_km = ?, total_amount = ? WHERE id = ?', [distanceKm, total, e.id]);
  await audit(conn, Number(e.id), userId, 'RECALCULATED', snapshot(e), { ...snapshot(e), actualDistanceKm: distanceKm, totalAmount: total });
}

export async function listExpenses(
  userId: number,
  f: { from?: Date; to?: Date; status?: ExpenseStatus; vehicleId?: number },
  page: number,
  pageSize: number,
) {
  const where = ['e.user_id = ?'];
  const params: unknown[] = [userId];
  if (f.from) { where.push('t.start_time >= ?'); params.push(f.from); }
  if (f.to) { where.push('t.start_time < ?'); params.push(f.to); }
  if (f.status) { where.push('e.status = ?'); params.push(f.status); }
  if (f.vehicleId) { where.push('t.vehicle_id = ?'); params.push(f.vehicleId); }
  const w = where.join(' AND ');
  const total = await queryOne(pool, `SELECT COUNT(*) AS n FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE ${w}`, params);
  const rows = await query(pool, `${EXPENSE_SELECT} WHERE ${w} ORDER BY t.start_time DESC LIMIT ? OFFSET ?`, [...params, pageSize, (page - 1) * pageSize]);
  return { data: rows.map(toExpense), pagination: { page, pageSize, total: Number(total?.n) } };
}

export async function getExpense(userId: number, id: number) {
  const row = await queryOne(pool, `${EXPENSE_SELECT} WHERE e.id = ? AND e.user_id = ?`, [id, userId]);
  if (!row) throw notFound('Expense');
  const auditLogs = await query(pool, 'SELECT id, action, old_value, new_value, created_at FROM expense_audit_logs WHERE expense_id = ? ORDER BY id', [id]);
  const attachments = await query(pool, 'SELECT id, file_name, mime_type, file_size, created_at FROM expense_attachments WHERE expense_id = ? ORDER BY id', [id]);
  return {
    ...toExpense(row),
    auditLogs: auditLogs.map((a) => ({ id: Number(a.id), action: a.action, oldValue: a.old_value, newValue: a.new_value, createdAt: a.created_at })),
    attachments: attachments.map((a) => ({ id: Number(a.id), fileName: a.file_name, mimeType: a.mime_type, fileSize: Number(a.file_size), createdAt: a.created_at })),
  };
}

/** Only the note is editable; the distance is re-read from the trip. Amounts are never taken from the client. */
export async function updateExpense(userId: number, id: number, input: { note: string | null }) {
  await withTransaction(async (conn) => {
    const e = await lockExpense(conn, userId, id);
    if (e.status !== 'DRAFT') throw conflict('EXPENSE_LOCKED', `A ${e.status} expense cannot be edited`);
    const trip = await queryOne(conn, 'SELECT actual_distance_km FROM trips WHERE id = ?', [e.trip_id]);
    const km = trip!.actual_distance_km as string;
    const total = calcExpenseAmount(km, e.rate_per_km);
    await exec(conn, 'UPDATE expenses SET note = ?, actual_distance_km = ?, total_amount = ? WHERE id = ?', [input.note, km, total, id]);
    await audit(conn, id, userId, 'UPDATED', snapshot(e), { ...snapshot(e), note: input.note, actualDistanceKm: km, totalAmount: total });
  });
  return getExpense(userId, id);
}

export async function recordExpense(userId: number, id: number) {
  await withTransaction(async (conn) => {
    const e = await lockExpense(conn, userId, id);
    if (e.status === 'RECORDED') return;
    if (e.status !== 'DRAFT') throw conflict('INVALID_TRANSITION', `Cannot record a ${e.status} expense`);
    const trip = await queryOne(conn, 'SELECT actual_distance_km FROM trips WHERE id = ?', [e.trip_id]);
    const km = trip!.actual_distance_km as string;
    const total = calcExpenseAmount(km, e.rate_per_km);
    await exec(conn, "UPDATE expenses SET status = 'RECORDED', actual_distance_km = ?, total_amount = ?, recorded_at = NOW(3) WHERE id = ?", [km, total, id]);
    await audit(conn, id, userId, 'RECORDED', snapshot(e), { ...snapshot(e), status: 'RECORDED', actualDistanceKm: km, totalAmount: total });
  });
  return getExpense(userId, id);
}

export async function cancelExpense(userId: number, id: number) {
  await withTransaction(async (conn) => {
    const e = await lockExpense(conn, userId, id);
    if (e.status === 'CANCELLED') return;
    await exec(conn, "UPDATE expenses SET status = 'CANCELLED' WHERE id = ?", [id]);
    await audit(conn, id, userId, 'CANCELLED', snapshot(e), { ...snapshot(e), status: 'CANCELLED' });
  });
  return getExpense(userId, id);
}

// ---- attachments (receipts) ----

const ALLOWED: { mime: string; ext: string; magic: (b: Buffer) => boolean }[] = [
  { mime: 'image/jpeg', ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { mime: 'image/webp', ext: 'webp', magic: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  { mime: 'application/pdf', ext: 'pdf', magic: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
];

/** Content must match the declared MIME type (magic bytes), not just the file name. */
export function detectFileType(declaredMime: string, buf: Buffer) {
  const t = ALLOWED.find((a) => a.mime === declaredMime);
  if (!t || !t.magic(buf)) throw new AppError(415, 'UNSUPPORTED_FILE', 'Only JPEG, PNG, WebP images and PDF files are allowed');
  return t;
}

export async function addAttachment(userId: number, expenseId: number, file: { originalname: string; mimetype: string; buffer: Buffer; size: number }) {
  const type = detectFileType(file.mimetype, file.buffer);
  const stored = `${crypto.randomUUID()}.${type.ext}`;
  const fileName = path.basename(file.originalname).replace(/[^\p{L}\p{M}\p{N}._ -]/gu, '_').slice(0, 200) || `receipt.${type.ext}`;
  await fs.mkdir(env.UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(env.UPLOAD_DIR, stored), file.buffer, { flag: 'wx' });
  try {
    await withTransaction(async (conn) => {
      const e = await lockExpense(conn, userId, expenseId);
      if (e.status === 'CANCELLED') throw conflict('EXPENSE_LOCKED', 'Cannot attach files to a cancelled expense');
      const res = await exec(conn, 'INSERT INTO expense_attachments (expense_id, file_name, file_path, mime_type, file_size) VALUES (?, ?, ?, ?, ?)', [
        expenseId, fileName, stored, type.mime, file.size,
      ]);
      await audit(conn, expenseId, userId, 'ATTACHMENT_ADDED', null, { attachmentId: res.insertId, fileName });
    });
  } catch (err) {
    await fs.rm(path.join(env.UPLOAD_DIR, stored), { force: true });
    throw err;
  }
  return getExpense(userId, expenseId);
}

export async function getAttachment(userId: number, expenseId: number, attachmentId: number) {
  const a = await queryOne(
    pool,
    `SELECT a.* FROM expense_attachments a JOIN expenses e ON e.id = a.expense_id WHERE a.id = ? AND a.expense_id = ? AND e.user_id = ?`,
    [attachmentId, expenseId, userId],
  );
  if (!a) throw notFound('Attachment');
  return { fileName: a.file_name as string, mimeType: a.mime_type as string, storedName: a.file_path as string };
}

export async function deleteAttachment(userId: number, expenseId: number, attachmentId: number) {
  const file = await getAttachment(userId, expenseId, attachmentId);
  await withTransaction(async (conn) => {
    const e = await lockExpense(conn, userId, expenseId);
    if (e.status === 'RECORDED') throw conflict('EXPENSE_LOCKED', 'Attachments of a recorded expense are kept for audit');
    await exec(conn, 'DELETE FROM expense_attachments WHERE id = ?', [attachmentId]);
    await audit(conn, expenseId, userId, 'ATTACHMENT_REMOVED', { attachmentId, fileName: file.fileName }, null);
  });
  await fs.rm(path.join(env.UPLOAD_DIR, file.storedName), { force: true });
}
