import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { userFromToken, type AuthUser } from '../services/authService.js';
import { AppError } from '../utils/errors.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: AuthUser;
  }
}

export const SESSION_COOKIE = 'mt_session';

const MS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
const cookieMaxAge = (() => {
  const m = /^(\d+)([smhd])$/.exec(env.JWT_EXPIRES_IN);
  return m ? Number(m[1]) * MS[m[2] as keyof typeof MS] : 7 * MS.d;
})();

/** httpOnly + SameSite=Strict: unreadable by scripts, not sent cross-site (CSRF). */
export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'strict', path: '/api', maxAge: cookieMaxAge });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: 'strict', path: '/api' });
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  const token = (req.cookies?.[SESSION_COOKIE] as string | undefined) ?? (header?.startsWith('Bearer ') ? header.slice(7) : undefined);
  const user = token ? await userFromToken(token) : null;
  if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in');
  req.user = user;
  next();
}

export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Administrator access required');
  next();
}

/** The authenticated user's id. Never taken from the request body. */
export const uid = (req: Request) => req.user!.id;
