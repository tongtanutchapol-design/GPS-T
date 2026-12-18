import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { pool, queryOne, exec, withTransaction } from '../db/pool.js';
import { AppError, conflict } from '../utils/errors.js';
import { getSettings } from './settingsService.js';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'USER' | 'ADMIN';
  lineUserId: string | null;
  tokenVersion: number;
}

const BCRYPT_COST = 12;
// Compared against when the email is unknown, so login timing does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer', BCRYPT_COST);

export const publicUser = (u: AuthUser) => ({ id: u.id, name: u.name, email: u.email, role: u.role, lineUserId: u.lineUserId });

const toUser = (r: Record<string, unknown>): AuthUser => ({
  id: Number(r.id),
  name: String(r.name),
  email: String(r.email),
  role: r.role as AuthUser['role'],
  lineUserId: (r.line_user_id ?? null) as string | null,
  tokenVersion: Number(r.token_version),
});

export function signToken(u: AuthUser): string {
  return jwt.sign({ tv: u.tokenVersion }, env.JWT_SECRET, {
    subject: String(u.id),
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
    algorithm: 'HS256',
  });
}

/** Verifies the JWT and re-checks the user in the database (active, token not revoked). */
export async function userFromToken(token: string): Promise<AuthUser | null> {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    return null;
  }
  const row = await queryOne(pool, 'SELECT id, name, email, role, line_user_id, token_version FROM users WHERE id = ? AND is_active = 1', [
    Number(payload.sub),
  ]);
  if (!row || Number(row.token_version) !== payload.tv) return null;
  return toUser(row);
}

export async function register(input: { name: string; email: string; password: string }): Promise<AuthUser> {
  const hash = await bcrypt.hash(input.password, BCRYPT_COST);
  return withTransaction(async (conn) => {
    // Lock the table's first row so two "first users" cannot both become ADMIN.
    const existing = await queryOne(conn, 'SELECT COUNT(*) AS n FROM users FOR UPDATE');
    const isFirst = Number(existing?.n) === 0;
    if (!isFirst && (await getSettings(conn)).registration_enabled !== 'true') {
      throw new AppError(403, 'REGISTRATION_CLOSED', 'Registration is closed. Ask an administrator.');
    }
    try {
      const res = await exec(conn, 'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)', [
        input.name,
        input.email,
        hash,
        isFirst ? 'ADMIN' : 'USER',
      ]);
      return { id: res.insertId, name: input.name, email: input.email, role: isFirst ? 'ADMIN' : 'USER', lineUserId: null, tokenVersion: 0 };
    } catch (err) {
      if ((err as { code?: string }).code === 'ER_DUP_ENTRY') throw conflict('EMAIL_TAKEN', 'This email is already registered');
      throw err;
    }
  });
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const row = await queryOne(pool, 'SELECT id, name, email, role, line_user_id, token_version, password_hash, is_active FROM users WHERE email = ?', [email]);
  const ok = await bcrypt.compare(password, row ? String(row.password_hash) : DUMMY_HASH);
  if (!row || !ok || !row.is_active) throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  return toUser(row);
}

/** lineUserId: undefined keeps the stored one, null clears it. */
export async function updateProfile(userId: number, name: string, lineUserId?: string | null): Promise<void> {
  if (lineUserId === undefined) await exec(pool, 'UPDATE users SET name = ? WHERE id = ?', [name, userId]);
  else await exec(pool, 'UPDATE users SET name = ?, line_user_id = ? WHERE id = ?', [name, lineUserId, userId]);
}

/** Changes the password and revokes every token issued before. */
export async function changePassword(userId: number, current: string, next: string): Promise<AuthUser> {
  const row = await queryOne(pool, 'SELECT password_hash FROM users WHERE id = ?', [userId]);
  if (!row || !(await bcrypt.compare(current, String(row.password_hash)))) {
    throw new AppError(400, 'INVALID_PASSWORD', 'Current password is incorrect');
  }
  await exec(pool, 'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?', [
    await bcrypt.hash(next, BCRYPT_COST),
    userId,
  ]);
  const user = await queryOne(pool, 'SELECT id, name, email, role, line_user_id, token_version FROM users WHERE id = ?', [userId]);
  return toUser(user!);
}
