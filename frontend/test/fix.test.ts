import { describe, expect, it } from 'vitest';
import { fixFromBrowser, fixFromNative, nativeGps } from '../src/features/gps/tracker';

describe('GPS fixes from both sources', () => {
  it('maps the Android plugin location (bearing = heading)', () => {
    expect(fixFromNative({ latitude: 19.9071, longitude: 99.831, accuracy: 8, altitude: 400, altitudeAccuracy: 3, bearing: 90, simulated: false, speed: 12.5, time: 1_700_000_000_000 }))
      .toEqual({ latitude: 19.9071, longitude: 99.831, accuracy: 8, speed: 12.5, heading: 90, at: 1_700_000_000_000 });
  });

  it('treats missing or negative speed/heading as unknown', () => {
    const fix = fixFromNative({ latitude: 19.9, longitude: 99.8, accuracy: 5, altitude: null, altitudeAccuracy: null, bearing: -1, simulated: false, speed: null, time: 1 });
    expect([fix.speed, fix.heading]).toEqual([null, null]);
  });

  it('maps a browser position the same way', () => {
    const pos = { coords: { latitude: 19.9, longitude: 99.8, accuracy: 10, speed: Number.NaN, heading: 180 }, timestamp: 5 } as GeolocationPosition;
    expect(fixFromBrowser(pos)).toEqual({ latitude: 19.9, longitude: 99.8, accuracy: 10, speed: null, heading: 180, at: 5 });
  });

  it('uses browser GPS outside the Android app', () => {
    expect(nativeGps).toBe(false);
  });
});
