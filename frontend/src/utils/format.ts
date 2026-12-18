import type { ExpenseStatus, Place, TripStatus } from '../types';

const TZ = 'Asia/Bangkok';

/** Place name, or its coordinates until a name is known (names come from OSRM). */
export const place = (p: Place | null, digits = 5) =>
  p ? (p.name ?? `${p.latitude.toFixed(digits)}, ${p.longitude.toFixed(digits)}`) : '–';

export const km = (v: string | number | null | undefined, digits = 2) =>
  v === null || v === undefined ? '–' : `${Number(v).toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: digits })} km`;

/** Money arrives as an exact decimal string from the backend; formatting never re-computes it. */
export const thb = (v: string | number | null | undefined) =>
  v === null || v === undefined ? '–' : `${Number(v).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ฿`;

export const dateTime = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('th-TH', { timeZone: TZ, dateStyle: 'medium', timeStyle: 'short' }) : '–';
export const date = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString('th-TH', { timeZone: TZ, dateStyle: 'medium' }) : '–');
export const time = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleTimeString('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '–';

export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || seconds < 0) return '–';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  return h ? `${h} ชม. ${m} นาที` : m ? `${m} นาที ${s} วิ` : `${s} วิ`;
}

export function ago(ms: number | null | undefined, now = Date.now()): string {
  if (!ms) return 'ยังไม่มี';
  const s = Math.max(0, Math.round((now - ms) / 1000));
  return s < 60 ? `${s} วินาทีที่แล้ว` : s < 3600 ? `${Math.floor(s / 60)} นาทีที่แล้ว` : `${Math.floor(s / 3600)} ชม.ที่แล้ว`;
}

/** Today as YYYY-MM-DD in Thailand time (the backend's report time zone). */
export const localToday = (daysAgo = 0) => new Date(Date.now() + 7 * 3_600_000 - daysAgo * 86_400_000).toISOString().slice(0, 10);

export const TRIP_STATUS: Record<TripStatus, { label: string; color: string }> = {
  RECORDING: { label: 'กำลังบันทึก', color: 'success' },
  PAUSED: { label: 'พักชั่วคราว', color: 'warning' },
  INTERRUPTED: { label: 'ขาดการเชื่อมต่อ', color: 'danger' },
  COMPLETED: { label: 'เสร็จสิ้น', color: 'primary' },
  CANCELLED: { label: 'ยกเลิก', color: 'secondary' },
};

export const EXPENSE_STATUS: Record<ExpenseStatus, { label: string; color: string }> = {
  DRAFT: { label: 'ร่าง', color: 'warning' },
  RECORDED: { label: 'บันทึกแล้ว', color: 'success' },
  CANCELLED: { label: 'ยกเลิก', color: 'secondary' },
};

export const REJECTION_REASON: Record<string, string> = {
  INVALID_COORDINATES: 'พิกัดไม่ถูกต้อง',
  INVALID_TIMESTAMP: 'เวลาไม่อยู่ในช่วงทริป',
  DUPLICATE_TIMESTAMP: 'จุดซ้ำ (เวลาเดียวกัน)',
  LOW_ACCURACY: 'ความแม่นยำต่ำ',
  BELOW_MIN_DISTANCE: 'ขยับน้อยกว่าเกณฑ์',
  GPS_DRIFT: 'GPS Drift',
  IMPLAUSIBLE_SPEED: 'ความเร็วผิดปกติ',
};
