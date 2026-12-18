import type { Request, Response } from 'express';
import { env } from '../config/env.js';
import { pool } from '../db/pool.js';
import { uid } from '../middleware/auth.js';
import * as checkins from '../services/checkinService.js';
import * as settings from '../services/settingsService.js';
import { osrmHealthy } from '../services/osrmService.js';
import { checkinBody, checkinListQuery, rateBody, settingsBody } from '../validators/index.js';

export async function health(_req: Request, res: Response) {
  const db = await pool.query('SELECT 1').then(() => 'up' as const, () => 'down' as const);
  const osrm = await osrmHealthy();
  // OSRM being down degrades estimates only; the app is healthy as long as the database is.
  res.status(db === 'up' ? 200 : 503).json({ status: db === 'up' ? 'ok' : 'error', db, osrm, time: new Date() });
}

/** Client config: map tiles are decoupled from routing and set by the server, not the build. */
export async function config(_req: Request, res: Response) {
  const s = await settings.getSettings();
  res.json({
    map: { tileUrl: env.TILE_URL, attribution: env.TILE_ATTRIBUTION, maxZoom: env.TILE_MAX_ZOOM },
    routingEnabled: Boolean(env.OSRM_URL),
    currentRate: await settings.currentRate(),
    gps: {
      minAccuracyM: Number(s.gps_min_accuracy_m),
      maxGapSeconds: Number(s.gps_max_gap_seconds),
      interruptAfterSeconds: Number(s.trip_interrupt_after_seconds),
    },
    currency: 'THB',
  });
}

export async function createCheckin(req: Request, res: Response) {
  res.status(201).json(await checkins.createCheckin(uid(req), checkinBody.parse(req.body)));
}

export async function listCheckins(req: Request, res: Response) {
  const { page, pageSize, tripId } = checkinListQuery.parse(req.query);
  res.json(await checkins.listCheckins(uid(req), page, pageSize, tripId));
}

export async function getSettings(_req: Request, res: Response) {
  res.json({ settings: await settings.listSettings(), rates: await settings.listRates() });
}

export async function updateSettings(req: Request, res: Response) {
  res.json({ settings: await settings.updateSettings(settingsBody.parse(req.body)) });
}

export async function createRate(req: Request, res: Response) {
  res.status(201).json(await settings.createRate(rateBody.parse(req.body)));
}

/** Public: lets the login page know whether to offer registration. */
export async function registrationStatus(_req: Request, res: Response) {
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM users');
  const s = await settings.getSettings();
  const n = Number((rows as { n: number }[])[0].n);
  res.json({ open: n === 0 || s.registration_enabled === 'true', firstUser: n === 0 });
}
