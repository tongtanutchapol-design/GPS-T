import { z } from 'zod';

const round = (dp: number) => (n: number) => Math.round(n * 10 ** dp) / 10 ** dp;
const isoDateTime = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const localDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s); // rejects 2026-13-01, 2026-02-30
  }, 'Not a real date');
const id = z.coerce.number().int().positive();

export const idParam = z.object({ id });
export const attachmentParams = z.object({ id, attachmentId: id });

export const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

// bcrypt only uses the first 72 bytes of a password.
const password = z.string().min(8).refine((p) => Buffer.byteLength(p) <= 72, 'Password is too long (max 72 bytes)');
const email = z.string().trim().toLowerCase().email().max(255);

export const registerBody = z.object({ name: z.string().trim().min(1).max(100), email, password });
export const loginBody = z.object({ email, password: z.string().min(1).max(200) });
export const profileBody = z.object({
  name: z.string().trim().min(1).max(100),
  // From LINE Developers (channel > Basic settings > "Your user ID"); empty clears it.
  lineUserId: z.string().trim().nullable().transform((v) => v || null).pipe(z.string().regex(/^U[0-9a-f]{32}$/, 'must look like U followed by 32 hex characters').nullable()).optional(),
});
export const changePasswordBody = z.object({ currentPassword: z.string().min(1), newPassword: password });

export const VEHICLE_TYPES = ['PERSONAL_CAR'] as const;
export const vehicleBody = z.object({
  vehicleName: z.string().trim().min(1).max(100),
  licensePlate: z.string().trim().min(1).max(30),
  vehicleType: z.enum(VEHICLE_TYPES).default('PERSONAL_CAR'),
  isActive: z.boolean().optional(),
});

export const TRIP_STATUSES = ['RECORDING', 'PAUSED', 'COMPLETED', 'INTERRUPTED', 'CANCELLED'] as const;
export const startTripBody = z.object({
  vehicleId: id,
  purpose: z.string().trim().min(1).max(255).default('Expense'),
});
export const tripActionBody = z.object({ at: isoDateTime.optional() }).default({});

const latitude = z.number().min(-90).max(90).transform(round(7));
const longitude = z.number().min(-180).max(180).transform(round(7));
const latLng = z.object({ latitude, longitude });

// Values are rounded to the precision the database stores, so re-validation is deterministic.
export const gpsPoint = z.object({
  clientPointId: z.string().uuid(),
  latitude,
  longitude,
  accuracy: z.number().min(0).max(100_000).transform(round(2)),
  speed: z.number().nullable().default(null).transform((v) => (v === null || v < 0 || v > 1000 ? null : round(2)(v))),
  heading: z.number().nullable().default(null).transform((v) => (v === null || v < 0 || v >= 360 ? null : round(2)(v))),
  recordedAt: isoDateTime,
  segmentStart: z.boolean().default(false),
});
export const locationBatchBody = z.object({
  points: z.array(gpsPoint).min(1).max(500),
  tracking: z.boolean().default(false),
});

export const routeEstimateBody = z
  .object({ destination: latLng.optional(), waypoints: z.array(latLng).max(10).optional() })
  .default({});

export const tripListQuery = pagination.extend({
  from: localDate.optional(),
  to: localDate.optional(),
  vehicleId: id.optional(),
  status: z.enum(TRIP_STATUSES).optional(),
  q: z.string().trim().max(40).optional(),
});

export const checkinBody = z.object({
  tripId: id.optional(),
  locationName: z.string().trim().min(1).max(255),
  latitude,
  longitude,
  accuracy: z.number().min(0).max(100_000).optional(),
  note: z.string().trim().max(1000).optional(),
  checkedInAt: isoDateTime.optional(),
});
export const checkinListQuery = pagination.extend({ tripId: id.optional() });

export const EXPENSE_STATUSES = ['DRAFT', 'RECORDED', 'CANCELLED'] as const;
export const expenseListQuery = pagination.extend({
  from: localDate.optional(),
  to: localDate.optional(),
  status: z.enum(EXPENSE_STATUSES).optional(),
  vehicleId: id.optional(),
});
export const expenseUpdateBody = z.object({ note: z.string().trim().max(500).nullable() });

export const reportQuery = z.object({
  from: localDate.optional(),
  to: localDate.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  vehicleId: id.optional(),
  status: z.enum(TRIP_STATUSES).optional(),
  q: z.string().trim().max(40).optional(),
});
export const exportQuery = reportQuery.extend({
  type: z.enum(['trips', 'expenses', 'day', 'week', 'month', 'year']).default('trips'),
  format: z.literal('csv').default('csv'),
});

export const settingsBody = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]));
export const rateBody = z.object({
  vehicleType: z.enum(VEHICLE_TYPES).default('PERSONAL_CAR'),
  ratePerKm: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{1,6}(\.\d{1,2})?$/, 'Up to 2 decimals')),
  effectiveFrom: isoDateTime,
});
