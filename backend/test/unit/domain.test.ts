import { describe, expect, it } from 'vitest';
import { haversineMeters } from '../../src/utils/geo.js';
import { calcExpenseAmount, metersToKm } from '../../src/utils/money.js';
import { DEFAULT_GPS_SETTINGS, validateTrack, type TrackPoint } from '../../src/services/gpsValidation.js';
import { nextStatus } from '../../src/services/tripStateMachine.js';

const M_PER_DEG_LAT = 111_195.08; // 2*pi*R/360 with R = 6371008.8
const T0 = Date.parse('2026-12-01T01:00:00.000Z');
const window = { start: new Date(T0), end: null, now: new Date(T0 + 3 * 3600_000) };

let seq = 0;
/** A point `northM` meters north of 13.75,100.5 (Bangkok) at T0 + `sec`. */
function pt(northM: number, sec: number, extra: Partial<TrackPoint> = {}): TrackPoint {
  seq += 1;
  return {
    clientPointId: `p-${String(seq).padStart(5, '0')}`,
    latitude: 13.75 + northM / M_PER_DEG_LAT,
    longitude: 100.5,
    accuracy: 10,
    speed: null,
    recordedAt: new Date(T0 + sec * 1000),
    segmentStart: false,
    ...extra,
  };
}
/** Drive north: n points, `stepM` apart, every `stepS` seconds. */
const drive = (n: number, stepM = 100, stepS = 5, fromM = 0, fromS = 0) =>
  Array.from({ length: n }, (_, i) => pt(fromM + i * stepM, fromS + i * stepS));
const run = (points: TrackPoint[]) => validateTrack(points, DEFAULT_GPS_SETTINGS, window);
const statusOf = (r: ReturnType<typeof run>, p: TrackPoint) => r.results.find((x) => x.clientPointId === p.clientPointId);

describe('haversine', () => {
  it('is zero for the same point and symmetric', () => {
    const a = { latitude: 13.7563, longitude: 100.5018 };
    const b = { latitude: 18.7883, longitude: 98.9853 };
    expect(haversineMeters(a, a)).toBe(0);
    expect(haversineMeters(a, b)).toBeCloseTo(haversineMeters(b, a), 6);
  });
  it('matches one degree of latitude', () => {
    expect(haversineMeters({ latitude: 13, longitude: 100 }, { latitude: 14, longitude: 100 })).toBeCloseTo(M_PER_DEG_LAT, 0);
  });
  it('Bangkok to Chiang Mai is about 583 km great-circle', () => {
    const d = haversineMeters({ latitude: 13.7563, longitude: 100.5018 }, { latitude: 18.7883, longitude: 98.9853 });
    expect(d / 1000).toBeGreaterThan(580);
    expect(d / 1000).toBeLessThan(587);
  });
});

describe('expense calculation (exact decimals)', () => {
  it.each([
    ['0.000', '0.00'],
    ['1.500', '7.50'],
    ['10.250', '51.25'],
    ['100.000', '500.00'],
    ['100', '500.00'],
    ['0.001', '0.01'], // 0.005 rounds half-up
  ])('%s km x 5.00 = %s THB', (km, expected) => {
    expect(calcExpenseAmount(km, '5.00')).toBe(expected);
  });
  it('rounds half-up at other rates', () => {
    expect(calcExpenseAmount('1.234', '5.55')).toBe('6.85'); // 6.8487
    expect(calcExpenseAmount('12345.678', '4.75')).toBe('58641.97'); // 58641.9705
  });
  it('rejects negatives and garbage', () => {
    expect(() => calcExpenseAmount('-1', '5.00')).toThrow();
    expect(() => calcExpenseAmount('abc', '5.00')).toThrow();
  });
  it('converts meters to km with 3 decimals', () => {
    expect(metersToKm(0)).toBe('0.000');
    expect(metersToKm(1500.4)).toBe('1.500');
    expect(metersToKm(1500.5)).toBe('1.501');
    expect(metersToKm(100_000)).toBe('100.000');
    expect(() => metersToKm(-1)).toThrow();
  });
});

describe('GPS validation and actual distance', () => {
  it('sums every accepted segment, not just start to end', () => {
    // Out 500 m north then back: start-to-end is 0, the drive is 1000 m.
    const out = drive(6, 100, 5);
    const back = Array.from({ length: 5 }, (_, i) => pt(400 - i * 100, 30 + i * 5));
    const r = run([...out, ...back]);
    expect(r.results.every((x) => x.status === 'ACCEPTED')).toBe(true);
    expect(r.totalDistanceM).toBeCloseTo(1000, 0);
    expect(r.segments).toBe(1);
  });

  it('rejects low accuracy points and does not count them', () => {
    const pts = drive(5);
    pts[2].accuracy = 31;
    const r = run(pts);
    expect(statusOf(r, pts[2])).toMatchObject({ status: 'REJECTED', reason: 'LOW_ACCURACY' });
    expect(r.totalDistanceM).toBeCloseTo(400, 0); // still 0 -> 400 m via the anchor
  });

  it('rejects a second point with the same timestamp', () => {
    const pts = drive(3);
    const dup = pt(250, 10); // same instant as pts[2]
    const r = run([...pts, dup]);
    const statuses = [statusOf(r, pts[2])!.status, statusOf(r, dup)!.status].sort();
    expect(statuses).toEqual(['ACCEPTED', 'REJECTED']);
    expect(r.results.filter((x) => x.reason === 'DUPLICATE_TIMESTAMP')).toHaveLength(1);
  });

  it('rejects timestamps outside the trip window and invalid coordinates', () => {
    const before = pt(0, -6 * 60);
    const future = pt(0, 4 * 3600);
    const island = { ...pt(0, 1), latitude: 0, longitude: 0 };
    const r = run([...drive(2), before, future, island]);
    expect(statusOf(r, before)!.reason).toBe('INVALID_TIMESTAMP');
    expect(statusOf(r, future)!.reason).toBe('INVALID_TIMESTAMP');
    expect(statusOf(r, island)!.reason).toBe('INVALID_COORDINATES');
    const ended = validateTrack([pt(0, 0), pt(100, 400)], DEFAULT_GPS_SETTINGS, { ...window, end: new Date(T0 + 60_000) });
    expect(ended.results[1].reason).toBe('INVALID_TIMESTAMP');
  });

  it('flags stationary drift and tiny moves, adding no distance', () => {
    const jitter = [0, 3, 8, 2, 12, 6].map((m, i) => pt(m, i * 5, { accuracy: 15 }));
    const r = run(jitter);
    expect(r.totalDistanceM).toBe(0);
    expect(r.results.map((x) => x.reason)).toEqual([null, 'BELOW_MIN_DISTANCE', 'GPS_DRIFT', 'BELOW_MIN_DISTANCE', 'GPS_DRIFT', 'GPS_DRIFT']);
  });

  it('accepts movement inside the accuracy radius when the device reports speed', () => {
    const r = run([pt(0, 0, { accuracy: 20 }), pt(12, 5, { accuracy: 20, speed: 2.4 })]);
    expect(r.results[1].status).toBe('ACCEPTED');
  });

  it('flags an implausible jump and keeps measuring from the last good point', () => {
    const pts = drive(3);
    const jump = pt(5000, 12); // 4.8 km in 2 s
    const after = pt(300, 15);
    const r = run([...pts, jump, after]);
    expect(statusOf(r, jump)).toMatchObject({ status: 'FLAGGED', reason: 'IMPLAUSIBLE_SPEED' });
    expect(statusOf(r, after)!.status).toBe('ACCEPTED');
    expect(r.totalDistanceM).toBeCloseTo(300, 0);
  });

  it('recovers from a bad first fix after repeated speed flags, without counting the jump', () => {
    const glitch = pt(20_000, 0); // bad first fix 20 km away
    const real = drive(6, 100, 5, 0, 5);
    const r = run([glitch, ...real]);
    expect(r.results.slice(1, 3).map((x) => x.reason)).toEqual(['IMPLAUSIBLE_SPEED', 'IMPLAUSIBLE_SPEED']);
    expect(r.segments).toBe(2);
    expect(r.totalDistanceM).toBeCloseTo(300, 0); // real[2] -> real[5]
  });

  it('does not join points across a GPS gap (missing segment)', () => {
    const first = drive(3); // 0..200 m, 0..10 s
    const second = drive(3, 100, 5, 5000, 10 + 300); // resumes 300 s later, 4.8 km away
    const r = run([...first, ...second]);
    expect(r.segments).toBe(2);
    expect(r.totalDistanceM).toBeCloseTo(400, 0); // 200 + 200, no fake 4.8 km
  });

  it('a long stop with live GPS is not a gap', () => {
    const toLight = drive(3); // 0..200 m
    const waiting = Array.from({ length: 40 }, (_, i) => pt(200 + (i % 2), 15 + i * 5)); // 200 s at the light
    const go = drive(3, 100, 5, 300, 220);
    const r = run([...toLight, ...waiting, ...go]);
    expect(r.segments).toBe(1);
    expect(r.totalDistanceM).toBeCloseTo(500, 0);
  });

  it('breaks the segment at a client segment start (resume / app reopen)', () => {
    const a = drive(3);
    const b = drive(3, 100, 5, 1000, 20).map((p, i) => ({ ...p, segmentStart: i === 0 }));
    const r = run([...a, ...b]);
    expect(r.segments).toBe(2);
    expect(r.totalDistanceM).toBeCloseTo(400, 0);
  });

  it('gives the same result for out-of-order uploads', () => {
    const pts = [...drive(10), pt(10_000, 51), pt(950, 55, { accuracy: 50 })];
    const shuffled = [...pts].reverse();
    expect(run(shuffled)).toEqual(run(pts));
  });
});

describe('trip state machine', () => {
  it('follows the workflow', () => {
    expect(nextStatus('RECORDING', 'pause')).toBe('PAUSED');
    expect(nextStatus('PAUSED', 'resume')).toBe('RECORDING');
    expect(nextStatus('RECORDING', 'stop')).toBe('COMPLETED');
    expect(nextStatus('RECORDING', 'interrupt')).toBe('INTERRUPTED');
    expect(nextStatus('INTERRUPTED', 'resume')).toBe('RECORDING');
    expect(nextStatus('PAUSED', 'cancel')).toBe('CANCELLED');
  });
  it('treats a replayed action as a no-op', () => {
    expect(nextStatus('COMPLETED', 'stop')).toBeNull();
    expect(nextStatus('PAUSED', 'pause')).toBeNull();
  });
  it('rejects invalid transitions', () => {
    expect(() => nextStatus('COMPLETED', 'resume')).toThrow();
    expect(() => nextStatus('CANCELLED', 'stop')).toThrow();
    expect(() => nextStatus('PAUSED', 'interrupt')).toThrow();
  });
});
