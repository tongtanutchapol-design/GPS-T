import { useEffect, useState } from 'react';
import { api } from '../services/api';
import type { AppConfig } from '../types';

let cached: Promise<AppConfig> | null = null;

/** Server-provided config (map tiles, current rate, GPS thresholds). Cached for the session. */
export function getConfig(): Promise<AppConfig> {
  cached ??= api.get<AppConfig>('/config').catch((err) => {
    cached = null;
    throw err;
  });
  return cached;
}
export const resetConfig = () => { cached = null; };

export function useConfig(): AppConfig | null {
  const [config, setConfig] = useState<AppConfig | null>(null);
  useEffect(() => {
    getConfig().then(setConfig, () => setConfig(null));
  }, []);
  return config;
}
