// Versioned SQL migrations: database/migrations/NNN_name.up.sql + NNN_name.down.sql
// Usage: migrate up | migrate down --yes | migrate status
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import mysql from 'mysql2/promise';
import { env } from '../config/env.js';

type Conn = mysql.Connection;

export function listMigrations(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.up.sql'))
    .map((f) => f.replace(/\.up\.sql$/, ''))
    .sort();
}

async function connect(): Promise<Conn> {
  const conn = await mysql.createConnection({
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: env.DB_NAME,
    multipleStatements: true,
    timezone: 'Z',
  });
  await conn.query("SET time_zone = '+00:00'");
  await conn.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(255) NOT NULL PRIMARY KEY,
    applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  return conn;
}

async function applied(conn: Conn): Promise<string[]> {
  const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT name FROM schema_migrations ORDER BY name');
  return rows.map((r) => r.name as string);
}

export async function migrateUp(dir = path.resolve(env.MIGRATIONS_DIR)): Promise<string[]> {
  const conn = await connect();
  try {
    const done = new Set(await applied(conn));
    const ran: string[] = [];
    for (const name of listMigrations(dir)) {
      if (done.has(name)) continue;
      // MySQL DDL auto-commits, so each migration is one file of statements applied in order.
      await conn.query(fs.readFileSync(path.join(dir, `${name}.up.sql`), 'utf8'));
      await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [name]);
      ran.push(name);
    }
    return ran;
  } finally {
    await conn.end();
  }
}

export async function migrateDown(dir = path.resolve(env.MIGRATIONS_DIR)): Promise<string | null> {
  const conn = await connect();
  try {
    const last = (await applied(conn)).pop();
    if (!last) return null;
    await conn.query(fs.readFileSync(path.join(dir, `${last}.down.sql`), 'utf8'));
    await conn.query('DELETE FROM schema_migrations WHERE name = ?', [last]);
    return last;
  } finally {
    await conn.end();
  }
}

async function main() {
  const [cmd, flag] = process.argv.slice(2);
  const dir = path.resolve(env.MIGRATIONS_DIR);
  if (cmd === 'up') {
    const ran = await migrateUp(dir);
    console.log(ran.length ? `Applied: ${ran.join(', ')}` : 'Database is up to date');
  } else if (cmd === 'down') {
    if (flag !== '--yes') {
      console.error('Rollback drops the newest migration and its data. Take a backup (scripts/backup.sh), then re-run with --yes');
      process.exit(1);
    }
    const name = await migrateDown(dir);
    console.log(name ? `Rolled back: ${name}` : 'Nothing to roll back');
  } else if (cmd === 'status') {
    const conn = await connect();
    const done = new Set(await applied(conn));
    await conn.end();
    for (const name of listMigrations(dir)) console.log(`${done.has(name) ? '[x]' : '[ ]'} ${name}`);
  } else {
    console.error('Usage: migrate up | down --yes | status');
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
