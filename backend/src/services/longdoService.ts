// Longdo Map reverse geocoding: Thai road / subdistrict / district names for a trip's start and end.
// Optional: does nothing until LONGDO_API_KEY is set. Sends only those two coordinates to Longdo.
// Names are labels only; distance and expenses never depend on them.
import { env } from '../config/env.js';
import type { LatLng } from '../utils/geo.js';

export interface LongdoOptions {
  url: string;
  key?: string;
  timeoutMs: number;
}

const defaults = (): LongdoOptions => ({ url: env.LONGDO_URL, key: env.LONGDO_API_KEY, timeoutMs: 5000 });

/** e.g. "ถนนพหลโยธิน ต.รอบเวียง อ.เมืองเชียงราย"; null when not configured, unknown, or Longdo fails. */
export async function longdoPlaceName(p: LatLng, o: LongdoOptions = defaults()): Promise<string | null> {
  if (!o.key) return null;
  const q = new URLSearchParams({
    lon: p.longitude.toFixed(6),
    lat: p.latitude.toFixed(6),
    key: o.key,
    locale: 'th',
    noelevation: '1',
    nopostcode: '1',
  });
  try {
    const res = await fetch(`${o.url}?${q}`, { signal: AbortSignal.timeout(o.timeoutMs) });
    if (!res.ok) return null;
    const b = (await res.json()) as Record<string, unknown>;
    const name = [b.road, b.subdistrict, b.district]
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      .map((v) => v.trim())
      .join(' ');
    return name ? name.slice(0, 255) : null; // column is VARCHAR(255)
  } catch {
    return null; // network error, timeout, non-JSON (e.g. quota page): keep the trip working
  }
}
