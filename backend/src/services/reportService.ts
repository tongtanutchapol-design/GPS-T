import { env } from '../config/env.js';
import { pool, query, queryOne, type Row } from '../db/pool.js';
import { getActiveTrip, toTrip, tripWhere, type TripFilters } from './tripService.js';

const offsetMs = (() => {
  const [, sign, h, m] = /^([+-])(\d{2}):(\d{2})$/.exec(env.APP_TZ_OFFSET)!;
  return (sign === '-' ? -1 : 1) * (Number(h) * 60 + Number(m)) * 60_000;
})();

/** YYYY-MM-DD in the app's time zone, `daysAgo` days back. */
export const localDate = (daysAgo = 0, now = Date.now()) => new Date(now + offsetMs - daysAgo * 86_400_000).toISOString().slice(0, 10);
export const localDateTime = (d: Date | null) => (d ? new Date(d.getTime() + offsetMs).toISOString().slice(0, 16).replace('T', ' ') : '');

// Money counts expenses that are not cancelled; distance counts trips that are not cancelled.
const AGG = `COUNT(*) AS trips,
  COALESCE(SUM(t.actual_distance_km), 0) AS distance_km,
  COALESCE(SUM(CASE WHEN e.status IN ('DRAFT','RECORDED') THEN e.total_amount END), 0) AS expense_amount,
  COALESCE(SUM(CASE WHEN e.status = 'RECORDED' THEN e.total_amount END), 0) AS recorded_amount`;
const FROM = 'FROM trips t LEFT JOIN expenses e ON e.trip_id = t.id';

const toAgg = (r: Row | undefined) => ({
  trips: Number(r?.trips ?? 0),
  distanceKm: String(r?.distance_km ?? '0.000'),
  expenseAmount: String(r?.expense_amount ?? '0.00'),
  recordedAmount: String(r?.recorded_amount ?? '0.00'),
});

function where(userId: number, f: TripFilters) {
  const w = tripWhere(userId, f);
  return f.status ? w : { sql: `${w.sql} AND t.status <> 'CANCELLED'`, params: w.params };
}

// Periods in local time. A week runs Monday to Sunday and is labelled by its Monday (YYYY-MM-DD).
const LOCAL = "CONVERT_TZ(t.start_time, '+00:00', ?)";
const PERIODS = {
  day: `DATE_FORMAT(${LOCAL}, '%Y-%m-%d')`,
  week: `DATE_FORMAT(${LOCAL} - INTERVAL WEEKDAY(${LOCAL}) DAY, '%Y-%m-%d')`,
  month: `DATE_FORMAT(${LOCAL}, '%Y-%m')`,
  year: `DATE_FORMAT(${LOCAL}, '%Y')`,
} as const;
export type Granularity = keyof typeof PERIODS;

export async function periodReport(userId: number, granularity: Granularity, f: TripFilters) {
  const w = where(userId, f);
  const expr = PERIODS[granularity];
  const rows = await query(
    pool,
    `SELECT ${expr} AS period, ${AGG} ${FROM} WHERE ${w.sql} GROUP BY period ORDER BY period`,
    [...Array(expr.split('?').length - 1).fill(env.APP_TZ_OFFSET), ...w.params],
  );
  const totals = await queryOne(pool, `SELECT ${AGG} ${FROM} WHERE ${w.sql}`, w.params);
  return { granularity, filters: f, rows: rows.map((r) => ({ period: r.period as string, ...toAgg(r) })), totals: toAgg(totals) };
}

export async function vehicleSummary(userId: number, f: TripFilters) {
  const w = where(userId, f);
  const rows = await query(
    pool,
    `SELECT t.vehicle_id, v.vehicle_name, v.license_plate, ${AGG} ${FROM} JOIN vehicles v ON v.id = t.vehicle_id
     WHERE ${w.sql} GROUP BY t.vehicle_id, v.vehicle_name, v.license_plate ORDER BY distance_km DESC`,
    w.params,
  );
  return rows.map((r) => ({ vehicleId: Number(r.vehicle_id), vehicleName: r.vehicle_name, licensePlate: r.license_plate, ...toAgg(r) }));
}

export async function expenseSummary(userId: number, f: TripFilters) {
  const w = tripWhere(userId, { ...f, status: undefined });
  const rows = await query(
    pool,
    `SELECT e.status, COUNT(*) AS expenses, COALESCE(SUM(e.actual_distance_km), 0) AS distance_km, COALESCE(SUM(e.total_amount), 0) AS amount
     FROM expenses e JOIN trips t ON t.id = e.trip_id WHERE ${w.sql} GROUP BY e.status ORDER BY e.status`,
    w.params,
  );
  return rows.map((r) => ({ status: r.status, expenses: Number(r.expenses), distanceKm: String(r.distance_km), amount: String(r.amount) }));
}

export async function dashboard(userId: number) {
  const today = localDate();
  const monthStart = `${today.slice(0, 7)}-01`;
  const sum = (from: string, to: string) => queryOne(pool, `SELECT ${AGG} ${FROM} WHERE ${where(userId, { from, to }).sql}`, where(userId, { from, to }).params);

  const [todayAgg, monthAgg, all, daily, monthly, byStatus, recent, activeTrip] = await Promise.all([
    sum(today, today),
    sum(monthStart, today),
    queryOne(pool, `SELECT ${AGG}, COALESCE(MAX(t.actual_distance_km), 0) AS longest_km ${FROM} WHERE t.user_id = ? AND t.status <> 'CANCELLED'`, [userId]),
    periodReport(userId, 'day', { from: localDate(29), to: today }),
    periodReport(userId, 'month', { from: `${localDate(366).slice(0, 7)}-01`, to: today }),
    query(pool, 'SELECT status, COUNT(*) AS n FROM trips WHERE user_id = ? GROUP BY status', [userId]),
    query(
      pool,
      `SELECT t.*, v.vehicle_name, v.license_plate, e.id AS expense_id, e.status AS expense_status, e.total_amount AS expense_amount
       FROM trips t JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN expenses e ON e.trip_id = t.id
       WHERE t.user_id = ? ORDER BY t.start_time DESC LIMIT 8`,
      [userId],
    ),
    getActiveTrip(userId),
  ]);

  const totals = toAgg(all);
  return {
    today: toAgg(todayAgg),
    month: toAgg(monthAgg),
    totals,
    activeTrip,
    dailyMileage: daily.rows.map((r) => ({ date: r.period, distanceKm: r.distanceKm, trips: r.trips })),
    monthlyExpense: monthly.rows.map((r) => ({ month: r.period, expenseAmount: r.expenseAmount, distanceKm: r.distanceKm })),
    tripStats: {
      byStatus: Object.fromEntries(byStatus.map((r) => [r.status, Number(r.n)])),
      averageDistanceKm: totals.trips ? (Number(totals.distanceKm) / totals.trips).toFixed(3) : '0.000',
      longestDistanceKm: String(all?.longest_km ?? '0.000'),
    },
    recentTrips: recent.map(toTrip),
  };
}

// ---- CSV export ----

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const toCsv = (header: string[], rows: unknown[][]) =>
  '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'; // BOM: Excel reads Thai

export async function exportCsv(userId: number, type: 'trips' | 'expenses' | Granularity, f: TripFilters) {
  if (type !== 'trips' && type !== 'expenses') {
    const r = await periodReport(userId, type, f);
    const sunday = (monday: string) => new Date(Date.parse(`${monday}T00:00:00Z`) + 6 * 86_400_000).toISOString().slice(0, 10);
    return toCsv(
      ['Period', 'Trips', 'Actual KM', 'Expense (THB)', 'Recorded expense (THB)'],
      r.rows.map((x) => [type === 'week' ? `${x.period} to ${sunday(x.period)}` : x.period, x.trips, x.distanceKm, x.expenseAmount, x.recordedAmount]),
    );
  }
  const w = tripWhere(userId, f);
  if (type === 'expenses') {
    const rows = await query(
      pool,
      `SELECT e.*, t.trip_number, t.start_time, v.vehicle_name, v.license_plate FROM expenses e JOIN trips t ON t.id = e.trip_id
       JOIN vehicles v ON v.id = t.vehicle_id WHERE ${w.sql} ORDER BY t.start_time LIMIT 50000`,
      w.params,
    );
    return toCsv(
      ['Expense ID', 'Trip number', 'Trip date', 'Vehicle', 'License plate', 'Actual KM', 'Rate/KM', 'Total (THB)', 'Status', 'Recorded at', 'Note'],
      rows.map((r) => [r.id, r.trip_number, localDateTime(r.start_time), r.vehicle_name, r.license_plate, r.actual_distance_km, r.rate_per_km,
        r.total_amount, r.status, localDateTime(r.recorded_at), r.note]),
    );
  }
  const rows = await query(
    pool,
    `SELECT t.*, v.vehicle_name, v.license_plate, e.total_amount, e.status AS expense_status FROM trips t
     JOIN vehicles v ON v.id = t.vehicle_id LEFT JOIN expenses e ON e.trip_id = t.id WHERE ${w.sql} ORDER BY t.start_time LIMIT 50000`,
    w.params,
  );
  return toCsv(
    ['Trip number', 'Start', 'End', 'Vehicle', 'License plate', 'Purpose', 'Start location', 'End location', 'Actual KM', 'Estimated KM (OSRM)',
      'Duration (min)', 'Status', 'Expense (THB)', 'Expense status'],
    rows.map((r) => [r.trip_number, localDateTime(r.start_time), localDateTime(r.end_time), r.vehicle_name, r.license_plate, r.purpose,
      r.start_location_name ?? (r.start_latitude ? `${r.start_latitude},${r.start_longitude}` : ''),
      r.end_location_name ?? (r.end_latitude ? `${r.end_latitude},${r.end_longitude}` : ''),
      r.actual_distance_km, r.estimated_distance_km, r.total_duration_seconds == null ? '' : Math.round(r.total_duration_seconds / 60),
      r.status, r.total_amount, r.expense_status]),
  );
}
