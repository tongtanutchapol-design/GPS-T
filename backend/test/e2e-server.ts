// Boots the REAL API on a throwaway MySQL 8.4 for browser end-to-end tests (frontend/e2e).
// Usage: npx tsx test/e2e-server.ts   (listens on PORT, default 3100)
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDB } from 'mysql-memory-server';
import { testEnv } from './globalSetup.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const db = await createDB({ version: '8.4.x', dbName: 'mileage_e2e', logLevel: 'ERROR' });
Object.assign(process.env, testEnv(db.port, db.username, db.dbName), {
  PORT: process.env.PORT ?? '3100',
  LOG_LEVEL: 'warn',
  UPLOAD_DIR: path.resolve(here, '../.e2e-uploads'),
});
const { migrateUp } = await import('../src/db/migrate.js');
await migrateUp(path.resolve(here, '../../database/migrations'));
await import('../src/server.js');

const shutdown = () => void db.stop().finally(() => process.exit(0));
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
