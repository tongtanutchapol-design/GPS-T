// Self-hosted OSRM client. Used only for ESTIMATES (route distance, road names), never for expenses.
// Every failure maps to an AppError so callers can degrade instead of breaking trip tracking.
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import type { LatLng } from '../utils/geo.js';

export interface OsrmOptions {
  baseUrl?: string;
  timeoutMs: number;
  retries: number;
}

const defaults = (): OsrmOptions => ({ baseUrl: env.OSRM_URL, timeoutMs: env.OSRM_TIMEOUT_MS, retries: env.OSRM_RETRIES });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const coord = (p: LatLng) => `${p.longitude.toFixed(6)},${p.latitude.toFixed(6)}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function osrmRequest(path: string, o: OsrmOptions = defaults()): Promise<any> {
  if (!o.baseUrl) throw new AppError(503, 'OSRM_NOT_CONFIGURED', 'Routing service is not configured');
  for (let attempt = 0; attempt <= o.retries; attempt++) {
    if (attempt > 0) await sleep(250 * 3 ** (attempt - 1));
    try {
      const res = await fetch(o.baseUrl.replace(/\/$/, '') + path, { signal: AbortSignal.timeout(o.timeoutMs) });
      const body = await res.json().catch(() => null);
      if (res.ok && body?.code === 'Ok') return body;
      // OSRM answers 4xx with a code (NoRoute, NoSegment, InvalidQuery): a real answer, do not retry.
      if (res.status >= 400 && res.status < 500 && body?.code) {
        throw new AppError(422, 'ROUTE_NOT_FOUND', `Routing failed: ${body.code}`);
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      // network error or timeout: retry
    }
  }
  throw new AppError(503, 'OSRM_UNAVAILABLE', 'Routing service is unavailable');
}

export interface RouteResult {
  distanceM: number;
  durationS: number;
  geometry: { type: 'LineString'; coordinates: [number, number][] };
}

export async function route(points: LatLng[], o?: OsrmOptions): Promise<RouteResult> {
  const body = await osrmRequest(`/route/v1/driving/${points.map(coord).join(';')}?overview=full&geometries=geojson&steps=false`, o);
  const r = body.routes[0];
  return { distanceM: r.distance, durationS: r.duration, geometry: r.geometry };
}

/** Name of the nearest road, or null when unknown or OSRM is down. */
export async function nearestRoadName(p: LatLng, o: OsrmOptions = { ...defaults(), retries: 0 }): Promise<string | null> {
  try {
    const body = await osrmRequest(`/nearest/v1/driving/${coord(p)}?number=1`, o);
    return body.waypoints?.[0]?.name || null;
  } catch {
    return null;
  }
}

export async function osrmHealthy(): Promise<'up' | 'down' | 'not_configured'> {
  if (!env.OSRM_URL) return 'not_configured';
  try {
    // Chiang Rai clock tower: inside both the chiangrai-mueang and thailand-latest datasets
    await osrmRequest('/nearest/v1/driving/99.8310,19.9071?number=1', { ...defaults(), timeoutMs: 2000, retries: 0 });
    return 'up';
  } catch {
    return 'down';
  }
}
