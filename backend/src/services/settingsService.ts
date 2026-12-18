import { z } from 'zod';
import { pool, query, exec, withTransaction, type Db } from '../db/pool.js';
import { AppError } from '../utils/errors.js';
import type { GpsSettings } from './gpsValidation.js';

const num = (min: number, max: number) => z.coerce.number().min(min).max(max).transform(String);

/** Every editable setting and its allowed range. */
export const settingSchemas = {
  gps_min_accuracy_m: num(5, 500),
  gps_min_distance_m: num(0, 100),
  gps_max_speed_kmh: num(30, 400),
  gps_max_gap_seconds: num(10, 3600),
  trip_interrupt_after_seconds: num(60, 86400),
  gps_retention_days: num(0, 3650),
  registration_enabled: z.enum(['true', 'false']),
} as const;

export type SettingKey = keyof typeof settingSchemas;

export async function getSettings(db: Db = pool): Promise<Record<string, string>> {
  const rows = await query(db, 'SELECT setting_key, setting_value FROM system_settings');
  return Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value]));
}

export async function listSettings() {
  const rows = await query(pool, 'SELECT setting_key, setting_value, description, updated_at FROM system_settings ORDER BY setting_key');
  return rows.map((r) => ({ key: r.setting_key, value: r.setting_value, description: r.description, updatedAt: r.updated_at }));
}

export async function updateSettings(updates: Record<string, unknown>) {
  const parsed: [string, string][] = [];
  for (const [key, value] of Object.entries(updates)) {
    const s = settingSchemas[key as SettingKey];
    if (!s) throw new AppError(400, 'VALIDATION_ERROR', `Unknown setting: ${key}`);
    const r = s.safeParse(value);
    if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', `Invalid value for ${key}: ${r.error.issues[0].message}`);
    parsed.push([key, r.data]);
  }
  for (const [key, value] of parsed) {
    await exec(pool, 'UPDATE system_settings SET setting_value = ? WHERE setting_key = ?', [value, key]);
  }
  return listSettings();
}

// ---- mileage rates (versioned: a new rate closes the previous one; expenses keep their snapshot) ----

const toRate = (r: Record<string, unknown>) => ({
  id: Number(r.id),
  vehicleType: r.vehicle_type as string,
  ratePerKm: r.rate_per_km as string,
  currency: r.currency as string,
  effectiveFrom: r.effective_from,
  effectiveTo: r.effective_to,
  isActive: Boolean(r.is_active),
});

export async function listRates() {
  return (await query(pool, 'SELECT * FROM mileage_rates ORDER BY vehicle_type, effective_from DESC')).map(toRate);
}

export async function currentRate(vehicleType = 'PERSONAL_CAR') {
  const r = await query(
    pool,
    `SELECT * FROM mileage_rates WHERE vehicle_type = ? AND is_active = 1 AND effective_from <= NOW(3)
     AND (effective_to IS NULL OR effective_to > NOW(3)) ORDER BY effective_from DESC LIMIT 1`,
    [vehicleType],
  );
  return r[0] ? toRate(r[0]) : null;
}

export async function createRate(input: { vehicleType: string; ratePerKm: string; effectiveFrom: Date }) {
  return withTransaction(async (conn) => {
    const open = await query(conn, 'SELECT * FROM mileage_rates WHERE vehicle_type = ? AND is_active = 1 AND effective_to IS NULL FOR UPDATE', [
      input.vehicleType,
    ]);
    if (open.some((r) => (r.effective_from as Date) >= input.effectiveFrom)) {
      throw new AppError(409, 'RATE_OVERLAP', 'A new rate must start after the current rate started');
    }
    for (const r of open) await exec(conn, 'UPDATE mileage_rates SET effective_to = ? WHERE id = ?', [input.effectiveFrom, r.id]);
    const res = await exec(conn, 'INSERT INTO mileage_rates (vehicle_type, rate_per_km, currency, effective_from) VALUES (?, ?, ?, ?)', [
      input.vehicleType,
      input.ratePerKm,
      'THB',
      input.effectiveFrom,
    ]);
    return toRate((await query(conn, 'SELECT * FROM mileage_rates WHERE id = ?', [res.insertId]))[0]);
  });
}

export async function getGpsSettings(db: Db = pool): Promise<GpsSettings> {
  const s = await getSettings(db);
  return {
    minAccuracyM: Number(s.gps_min_accuracy_m ?? 30),
    minDistanceM: Number(s.gps_min_distance_m ?? 5),
    maxSpeedKmh: Number(s.gps_max_speed_kmh ?? 160),
    maxGapSeconds: Number(s.gps_max_gap_seconds ?? 120),
  };
}
