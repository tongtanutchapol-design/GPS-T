// Starts a real, throwaway MySQL 8.4 server and applies the real migrations.
import path from 'node:path';
import { createDB, type MySQLDB } from 'mysql-memory-server';
import type { TestProject } from 'vitest/node';

let db: MySQLDB;

export async function setup(project: TestProject) {
  db = await createDB({ version: '8.4.x', dbName: 'mileage_test', logLevel: 'ERROR' });
  project.provide('dbPort', db.port);
  project.provide('dbUser', db.username);
  project.provide('dbName', db.dbName);
  Object.assign(process.env, testEnv(db.port, db.username, db.dbName));
  const { migrateUp } = await import('../src/db/migrate.js');
  await migrateUp(path.resolve(import.meta.dirname, '../../database/migrations'));
}

export async function teardown() {
  await db?.stop();
}

export function testEnv(port: number, user: string, name: string) {
  return {
    NODE_ENV: 'test',
    DB_HOST: '127.0.0.1',
    DB_PORT: String(port),
    DB_USER: user,
    DB_PASSWORD: '',
    DB_NAME: name,
    JWT_SECRET: 'test-only-secret-0123456789abcdef0123456789',
    COOKIE_SECURE: 'false',
    LOG_LEVEL: 'silent',
    OSRM_URL: '',
    UPLOAD_DIR: path.resolve(import.meta.dirname, '../.test-uploads'),
    RUN_JOBS: 'false',
  };
}

declare module 'vitest' {
  export interface ProvidedContext {
    dbPort: number;
    dbUser: string;
    dbName: string;
  }
}
