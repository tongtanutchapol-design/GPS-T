// LINE notifications through the Messaging API (LINE Notify closed on 2025-03-31).
// Optional: nothing is sent unless LINE_CHANNEL_ACCESS_TOKEN is set and the user saved their LINE user ID.
// Best effort: a LINE failure never fails a trip. Message text is never logged (it holds place names).
import { env } from '../config/env.js';
import { pool, queryOne, type Row } from '../db/pool.js';
import { logger } from '../utils/logger.js';
import { calcExpenseAmount } from '../utils/money.js';
import { rateFor } from './expenseService.js';
import { localDateTime } from './reportService.js';

export interface LineOptions { url: string; token?: string; timeoutMs: number }
const defaults = (): LineOptions => ({ url: env.LINE_PUSH_URL, token: env.LINE_CHANNEL_ACCESS_TOKEN, timeoutMs: 5000 });

export async function pushLine(to: string | null, text: string, o: LineOptions = defaults()): Promise<boolean> {
  if (!o.token || !to) return false;
  try {
    const res = await fetch(o.url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${o.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, messages: [{ type: 'text', text: text.slice(0, 5000) }] }),
      signal: AbortSignal.timeout(o.timeoutMs),
    });
    if (!res.ok) logger.warn({ status: res.status }, 'LINE push failed');
    return res.ok;
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'LINE push failed');
    return false;
  }
}

const hhmm = (d: Date | null) => localDateTime(d).slice(11);
const place = (t: Row, side: 'start' | 'end') =>
  t[`${side}_location_name`] ?? (t[`${side}_latitude`] == null ? '–' : `${Number(t[`${side}_latitude`]).toFixed(5)}, ${Number(t[`${side}_longitude`]).toFixed(5)}`);
const duration = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} ชม. ${Math.floor((s % 3600) / 60)} นาที` : `${Math.floor(s / 60)} นาที`);

/** amount/rate are null when no mileage rate applies to the vehicle. */
export function tripFinishedText(t: Row, amount: string | null, rate: string | null): string {
  return [
    `✅ จบทริป ${t.trip_number}`,
    `${place(t, 'start')} → ${place(t, 'end')}`,
    `${hhmm(t.start_time)}–${hhmm(t.end_time)} · ${duration(Number(t.total_duration_seconds ?? 0))}`,
    `ระยะทางจริง ${t.actual_distance_km} กม.`,
    ...(amount ? [`ค่าเบิก ${amount} บาท (${rate} บาท/กม.)`] : []),
  ].join('\n');
}

export const interruptedText = (t: Row, minutes: number) =>
  `⚠️ ทริป ${t.trip_number} ไม่ได้รับ GPS เกิน ${minutes} นาที\nเปิดแอปเพื่อบันทึกต่อ ระยะช่วงที่ขาดหายจะไม่ถูกนับ`;

export const longTripText = (t: Row, hours: number) =>
  `⏰ ทริป ${t.trip_number} ยังไม่จบ (เริ่ม ${hhmm(t.start_time)} ผ่านไปกว่า ${hours} ชั่วโมง)\nถ้าถึงที่หมายแล้ว เปิดแอปแล้วกดจบทริป`;

async function lineUserOf(userId: unknown): Promise<string | null> {
  const u = await queryOne(pool, 'SELECT line_user_id FROM users WHERE id = ? AND is_active = 1', [userId]);
  return (u?.line_user_id ?? null) as string | null;
}

/** Sends one message to the trip owner's LINE. Never throws. */
export async function notifyOwner(t: Row, text: string, o: LineOptions = defaults()): Promise<void> {
  if (!o.token) return;
  try {
    await pushLine(await lineUserOf(t.user_id), text, o);
  } catch (err) {
    logger.warn({ tripId: t.id, err: (err as Error).message }, 'LINE notification failed');
  }
}

/** After a trip is stopped and its place names are filled in. */
export async function notifyTripFinished(tripId: number, o: LineOptions = defaults()): Promise<void> {
  if (!o.token) return;
  try {
    const t = await queryOne(pool, 'SELECT t.*, v.vehicle_type FROM trips t JOIN vehicles v ON v.id = t.vehicle_id WHERE t.id = ?', [tripId]);
    if (!t) return;
    // Same rate and formula as the expense created from this trip.
    const rate = await rateFor(pool, t.vehicle_type, t.start_time).catch(() => null);
    const amount = rate ? calcExpenseAmount(t.actual_distance_km, rate.rate_per_km) : null;
    await notifyOwner(t, tripFinishedText(t, amount, rate?.rate_per_km ?? null), o);
  } catch (err) {
    logger.warn({ tripId, err: (err as Error).message }, 'LINE notification failed');
  }
}
