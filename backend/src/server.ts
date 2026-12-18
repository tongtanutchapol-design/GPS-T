import { env } from './config/env.js';
import { createApp } from './app.js';
import { pool } from './db/pool.js';
import { startJobs } from './jobs/tripJobs.js';
import { logger } from './utils/logger.js';

const server = createApp().listen(env.PORT, () => logger.info({ port: env.PORT }, 'API listening'));
const stopJobs = env.RUN_JOBS ? startJobs() : () => {};

function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down');
  stopJobs();
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
