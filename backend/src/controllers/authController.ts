import type { Request, Response } from 'express';
import * as auth from '../services/authService.js';
import { clearSessionCookie, setSessionCookie, uid } from '../middleware/auth.js';
import { changePasswordBody, loginBody, profileBody, registerBody } from '../validators/index.js';

export async function register(req: Request, res: Response) {
  const user = await auth.register(registerBody.parse(req.body));
  setSessionCookie(res, auth.signToken(user));
  res.status(201).json({ user: auth.publicUser(user) });
}

export async function login(req: Request, res: Response) {
  const { email, password } = loginBody.parse(req.body);
  const user = await auth.login(email, password);
  setSessionCookie(res, auth.signToken(user));
  res.json({ user: auth.publicUser(user) });
}

export function logout(_req: Request, res: Response) {
  clearSessionCookie(res);
  res.status(204).end();
}

export function me(req: Request, res: Response) {
  res.json({ user: auth.publicUser(req.user!) });
}

export async function updateMe(req: Request, res: Response) {
  const { name, lineUserId } = profileBody.parse(req.body);
  await auth.updateProfile(uid(req), name, lineUserId);
  res.json({ user: { ...auth.publicUser(req.user!), name, ...(lineUserId !== undefined && { lineUserId }) } });
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = changePasswordBody.parse(req.body);
  const user = await auth.changePassword(uid(req), currentPassword, newPassword);
  setSessionCookie(res, auth.signToken(user)); // older sessions are revoked
  res.json({ user: auth.publicUser(user) });
}
