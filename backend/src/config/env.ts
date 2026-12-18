import { z } from 'zod';

const bool = (def: boolean) =>
  z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => (v === undefined ? def : v === 'true' || v === '1'));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DB_HOST: z.string().min(1),
  DB_PORT: z.coerce.number().int().default(3306),
  DB_USER: z.string().min(1),
  DB_PASSWORD: z.string().default(''),
  DB_NAME: z.string().min(1),
  DB_POOL_SIZE: z.coerce.number().int().default(10),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('7d'),
  COOKIE_SECURE: bool(true),
  TRUST_PROXY: z.coerce.number().int().default(1),
  CORS_ORIGIN: z.string().optional(),
  OSRM_URL: z.string().url().optional().or(z.literal('').transform(() => undefined)),
  OSRM_TIMEOUT_MS: z.coerce.number().int().default(5000),
  OSRM_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  LONGDO_API_KEY: z.string().optional(),
  LONGDO_URL: z.string().url().default('https://api.longdo.com/map/services/address'),
  LINE_CHANNEL_ACCESS_TOKEN: z.string().optional(),
  LINE_PUSH_URL: z.string().url().default('https://api.line.me/v2/bot/message/push'),
  UPLOAD_DIR: z.string().default('./storage/uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(5),
  APP_TZ_OFFSET: z.string().regex(/^[+-]\d{2}:\d{2}$/).default('+07:00'),
  TILE_URL: z.string().default('https://tile.openstreetmap.org/{z}/{x}/{y}.png'),
  TILE_ATTRIBUTION: z
    .string()
    .default('&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'),
  TILE_MAX_ZOOM: z.coerce.number().int().default(19),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  RUN_JOBS: bool(true),
  MIGRATIONS_DIR: z.string().default('../database/migrations'),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${msg}`);
  }
  return parsed.data;
}

export const env: Env = loadEnv();
