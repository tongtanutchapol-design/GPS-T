import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';
import { pool, query, withTransaction, exec } from '../../src/db/pool.js';
import { listMigrations } from '../../src/db/migrate.js';

afterAll(() => pool.end());

describe('database', () => {
  it('rolls back a failed transaction completely', async () => {
    const key = `tx_test_${Date.now()}`;
    await expect(
      withTransaction(async (conn) => {
        await exec(conn, 'INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?)', [key, '1']);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(await query(pool, 'SELECT * FROM system_settings WHERE setting_key = ?', [key])).toHaveLength(0);
  });

  it('applied every migration, with InnoDB/utf8mb4 tables and seed data', async () => {
    const applied = (await query(pool, 'SELECT name FROM schema_migrations ORDER BY name')).map((r) => r.name);
    expect(applied).toEqual(listMigrations(path.resolve(import.meta.dirname, '../../../database/migrations')));
    const tables = await query(pool, "SELECT table_name AS t, engine AS engine_name, table_collation AS c FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name <> 'schema_migrations'");
    expect(tables).toHaveLength(10);
    for (const t of tables) {
      expect(t.engine_name).toBe('InnoDB');
      expect(t.c).toMatch(/^utf8mb4/);
    }
    const [rate] = await query(pool, "SELECT rate_per_km, currency FROM mileage_rates WHERE vehicle_type = 'PERSONAL_CAR' ORDER BY id LIMIT 1");
    expect(rate).toMatchObject({ rate_per_km: '5.00', currency: 'THB' });
  });

  it('enforces one active trip per user at the database level', async () => {
    const [u] = await query(pool, 'SELECT id FROM users ORDER BY id LIMIT 1');
    const [v] = await query(pool, 'SELECT id FROM vehicles WHERE user_id = ? LIMIT 1', [u.id]);
    if (!u || !v) return; // runs after api.test.ts in the same database
    const insert = () =>
      exec(pool, "INSERT INTO trips (user_id, vehicle_id, trip_number, purpose, start_time, status) VALUES (?, ?, UUID(), 'x', NOW(3), 'PAUSED')", [u.id, v.id]);
    await exec(pool, "UPDATE trips SET status = 'CANCELLED' WHERE user_id = ? AND active_lock = 1", [u.id]);
    await insert();
    await expect(insert()).rejects.toMatchObject({ code: 'ER_DUP_ENTRY' });
  });
});

// Same mysqldump flags and gzip pipeline as scripts/backup.sh, restored like scripts/restore.sh.
function findBinary(name: string): string | null {
  const root = path.join(os.tmpdir(), 'mysqlmsn', 'binaries');
  if (!fs.existsSync(root)) return null;
  for (const version of fs.readdirSync(root)) {
    for (const file of [name, `${name}.exe`]) {
      const p = path.join(root, version, 'mysql', 'bin', file);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

describe('backup and restore', () => {
  const mysqldump = findBinary('mysqldump');
  const mysql = findBinary('mysql');
  it.runIf(mysqldump && mysql)('restores a gzipped dump into an identical database', async () => {
    const conn = ['-h', '127.0.0.1', '-P', String(process.env.DB_PORT), '-u', String(process.env.DB_USER)];
    const dump = execFileSync(mysqldump!, [...conn, '--single-transaction', '--routines', '--triggers', '--no-tablespaces', '--set-gtid-purged=OFF', String(process.env.DB_NAME)], {
      maxBuffer: 512 * 1024 * 1024,
    });
    const gz = zlib.gzipSync(dump);
    expect(gz.length).toBeGreaterThan(0);

    const target = 'mileage_restore_test';
    execFileSync(mysql!, [...conn, '-e', `DROP DATABASE IF EXISTS ${target}; CREATE DATABASE ${target} CHARACTER SET utf8mb4`]);
    execFileSync(mysql!, [...conn, target], { input: zlib.gunzipSync(gz) });

    const tables = (await query(pool, 'SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE()')).map((r) => r.t as string);
    for (const t of tables) {
      const [a] = await query(pool, `SELECT COUNT(*) AS n FROM \`${t}\``);
      const [b] = await query(pool, `SELECT COUNT(*) AS n FROM \`${target}\`.\`${t}\``);
      expect(Number(b.n), t).toBe(Number(a.n));
    }
    const [sumA] = await query(pool, 'SELECT COALESCE(SUM(total_amount), 0) AS s FROM expenses');
    const [sumB] = await query(pool, `SELECT COALESCE(SUM(total_amount), 0) AS s FROM \`${target}\`.expenses`);
    expect(sumB.s).toBe(sumA.s);
    execFileSync(mysql!, [...conn, '-e', `DROP DATABASE ${target}`]);
  });
});
