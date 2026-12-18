import { env } from '../config/env.js';
import { interruptedText, longTripText, notifyOwner } from '../services/lineService.js';
import { getSettings } from '../services/settingsService.js';
import { markInterruptedTrips, markLongTrips, purgeOldLocations } from '../services/tripService.js';
import { logger } from '../utils/logger.js';

/** "Forgot to stop the trip?" LINE reminder; trips in Mueang Chiang Rai are far shorter. */
const LONG_TRIP_HOURS = 3;

async function runOnce() {
  const s = await getSettings();
  const afterSeconds = Number(s.trip_interrupt_after_seconds ?? 600);
  const interrupted = await markInterruptedTrips(afterSeconds);
  if (interrupted.length) logger.info({ interrupted: interrupted.length }, 'trips marked INTERRUPTED');
  for (const t of interrupted) await notifyOwner(t, interruptedText(t, Math.round(afterSeconds / 60)));
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) return; // the reminder exists only as a LINE message
  for (const t of await markLongTrips(LONG_TRIP_HOURS)) await notifyOwner(t, longTripText(t, LONG_TRIP_HOURS));
}

async function retention() {
  const purged = await purgeOldLocations(Number((await getSettings()).gps_retention_days ?? 0));
  if (purged) logger.info({ purged }, 'old GPS points purged (retention policy)');
}

export function startJobs(): () => void {
  const guard = (fn: () => Promise<void>, name: string) => () => fn().catch((err) => logger.error({ err: (err as Error).message }, `${name} failed`));
  const a = setInterval(guard(runOnce, 'interrupt job'), 60_000);
  const b = setInterval(guard(retention, 'retention job'), 6 * 3_600_000);
  void guard(retention, 'retention job')();
  return () => {
    clearInterval(a);
    clearInterval(b);
  };
}
