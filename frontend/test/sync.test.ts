import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { enqueueAction, enqueuePoint, getDb, listFailed, queueStats, retryFailed, discardFailed, getMeta } from '../src/features/gps/queue';
import { backoffMs, flushQueue, BATCH_SIZE } from '../src/features/gps/sync';

let n = 0;
const point = (tripId = 1, extra = {}) => ({
  clientPointId: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  tripId,
  latitude: 13.75,
  longitude: 100.5,
  accuracy: 8,
  speed: null,
  heading: null,
  recordedAt: new Date(1_700_000_000_000 + n * 5000).toISOString(),
  segmentStart: false,
  ...extra,
});

type Call = { url: string; body: { points?: { clientPointId: string }[]; tracking?: boolean; at?: string } };
/** Scripted server: `handler` decides each response. Records every request. */
function server(handler: (call: Call, i: number) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const call = { url, body: JSON.parse(String(init.body)) };
    calls.push(call);
    return handler(call, calls.length - 1);
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ackAll = (c: Call) => json({ ackedIds: c.body.points!.map((p) => p.clientPointId), trip: { status: 'RECORDING', actualDistanceKm: '1.234' } });

beforeEach(async () => {
  const db = await getDb();
  await Promise.all([db.clear('points'), db.clear('actions'), db.clear('meta')]);
});

describe('offline queue', () => {
  it('keeps points until the server acknowledges them', async () => {
    for (let i = 0; i < 3; i++) await enqueuePoint(point());
    const s = server((c) => json({ ackedIds: [c.body.points![0].clientPointId], trip: { status: 'RECORDING', actualDistanceKm: '0.100' } }));
    const r = await flushQueue({ fetchImpl: s.fetchImpl });
    expect(r.sentPoints).toBe(1);
    expect((await queueStats()).pendingPoints).toBe(2); // unacknowledged points stay
  });

  it('uploads in batches and records the server distance', async () => {
    for (let i = 0; i < BATCH_SIZE + 5; i++) await enqueuePoint(point(7));
    const s = server(ackAll);
    const r = await flushQueue({ fetchImpl: s.fetchImpl, isTracking: (id) => id === 7 });
    expect(s.calls.map((c) => c.body.points!.length)).toEqual([BATCH_SIZE, 5]);
    expect(s.calls[0].url).toBe('/api/trips/7/locations/batch');
    expect(s.calls[0].body.tracking).toBe(true);
    expect(r.sentPoints).toBe(BATCH_SIZE + 5);
    expect((await queueStats()).pendingPoints).toBe(0);
    expect(await getMeta('lastSync')).toMatchObject({ trips: { 7: { actualDistanceKm: '1.234' } } });
  });

  it('keeps everything when offline and backs off', async () => {
    await enqueuePoint(point());
    const offline = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    const r = await flushQueue({ fetchImpl: offline, now: () => 1000 });
    expect(r.offline).toBe(true);
    const [p] = await (await getDb()).getAll('points');
    expect(p).toMatchObject({ state: 'pending', attempts: 1, lastError: 'network error' });
    expect(p.nextAttemptAt).toBeGreaterThanOrEqual(3000);
    // not due yet: nothing is sent
    const s = server(ackAll);
    await flushQueue({ fetchImpl: s.fetchImpl, now: () => 1500 });
    expect(s.calls).toHaveLength(0);
    // due: sent
    await flushQueue({ fetchImpl: s.fetchImpl, now: () => 10_000 });
    expect(s.calls).toHaveLength(1);
  });

  it('backoff doubles and is capped', () => {
    const noJitter = () => 0;
    expect([1, 2, 3, 4].map((a) => backoffMs(a, noJitter))).toEqual([2000, 4000, 8000, 16000]);
    expect(backoffMs(30, noJitter)).toBe(300_000);
  });

  it('retries server errors, parks permanent errors in the failed queue', async () => {
    await enqueuePoint(point(1));
    await enqueuePoint(point(2));
    const s = server((c) => (c.url.includes('/trips/1/') ? json({}, 503) : json({ error: { message: 'Trip not found' } }, 404)));
    const r = await flushQueue({ fetchImpl: s.fetchImpl });
    expect(r.failed).toBe(1);
    expect(await queueStats()).toMatchObject({ pendingPoints: 1, failedPoints: 1 });
    expect((await listFailed()).points[0]).toMatchObject({ tripId: 2, lastError: 'HTTP 404: Trip not found' });

    await retryFailed();
    expect(await queueStats()).toMatchObject({ pendingPoints: 2, failedPoints: 0 });
    await flushQueue({ fetchImpl: server(() => json({}, 422)).fetchImpl, now: () => Date.now() + 3_600_000 });
    await discardFailed();
    expect(await queueStats()).toMatchObject({ pendingPoints: 0, failedPoints: 0 });
  });

  it('keeps the queue on 401 (session expired)', async () => {
    await enqueuePoint(point());
    const r = await flushQueue({ fetchImpl: server(() => json({}, 401)).fetchImpl });
    expect(r.unauthorized).toBe(true);
    expect((await queueStats()).pendingPoints).toBe(1);
  });

  it('runs one upload at a time (no duplicate batches)', async () => {
    await enqueuePoint(point());
    const s = server(async (c) => {
      await new Promise((r) => setTimeout(r, 20));
      return ackAll(c);
    });
    const [a, b] = await Promise.all([flushQueue({ fetchImpl: s.fetchImpl }), flushQueue({ fetchImpl: s.fetchImpl })]);
    expect(a).toBe(b);
    expect(s.calls).toHaveLength(1);
  });

  it('sends trip actions after points, in order, and parks rejected ones', async () => {
    await enqueuePoint(point(3));
    await enqueueAction(3, 'pause', '2026-01-01T00:00:00.000Z');
    await enqueueAction(3, 'resume', '2026-01-01T00:01:00.000Z');
    await enqueueAction(3, 'stop', '2026-01-01T00:02:00.000Z');
    const s = server((c) => {
      if (c.url.endsWith('/batch')) return ackAll(c);
      if (c.url.endsWith('/stop')) return json({ error: { message: 'Cannot stop a CANCELLED trip' } }, 409);
      return json({ status: c.url.endsWith('/pause') ? 'PAUSED' : 'RECORDING', actualDistanceKm: '0.000' });
    });
    const r = await flushQueue({ fetchImpl: s.fetchImpl });
    expect(s.calls.map((c) => c.url.split('/').pop())).toEqual(['batch', 'pause', 'resume', 'stop']);
    expect(s.calls[1].body.at).toBe('2026-01-01T00:00:00.000Z');
    expect(r).toMatchObject({ sentPoints: 1, sentActions: 2, failed: 1 });
    expect((await listFailed()).actions[0]).toMatchObject({ type: 'stop' });
  });

  it('holds later actions of a trip while an earlier one waits to retry', async () => {
    await enqueueAction(4, 'pause');
    await enqueueAction(4, 'stop');
    const s = server(() => json({}, 502));
    await flushQueue({ fetchImpl: s.fetchImpl });
    expect(s.calls).toHaveLength(1); // stop not sent before pause succeeded
    expect((await queueStats()).pendingActions).toBe(2);
  });
});
