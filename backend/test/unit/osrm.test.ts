import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { nearestRoadName, osrmRequest, route } from '../../src/services/osrmService.js';

let server: http.Server | undefined;
afterEach(() => server?.close());

/** A stand-in OSRM HTTP server whose behaviour per request is scripted. */
async function fakeOsrm(handler: (n: number, res: http.ServerResponse) => void) {
  let n = 0;
  server = http.createServer((_req, res) => handler(++n, res));
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { baseUrl: `http://127.0.0.1:${port}`, calls: () => n };
}
const json = (res: http.ServerResponse, status: number, body: unknown) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
const okRoute = { code: 'Ok', routes: [{ distance: 12345.6, duration: 900, geometry: { type: 'LineString', coordinates: [[100.5, 13.75], [100.6, 13.8]] } }] };

describe('OSRM client', () => {
  it('returns route distance and geometry', async () => {
    const s = await fakeOsrm((_n, res) => json(res, 200, okRoute));
    const r = await route([{ latitude: 13.75, longitude: 100.5 }, { latitude: 13.8, longitude: 100.6 }], { baseUrl: s.baseUrl, timeoutMs: 1000, retries: 0 });
    expect(r.distanceM).toBe(12345.6);
    expect(r.geometry.type).toBe('LineString');
  });

  it('retries server errors and then succeeds', async () => {
    const s = await fakeOsrm((n, res) => (n < 3 ? json(res, 500, {}) : json(res, 200, okRoute)));
    await expect(osrmRequest('/route/v1/driving/1,1;2,2', { baseUrl: s.baseUrl, timeoutMs: 1000, retries: 2 })).resolves.toMatchObject({ code: 'Ok' });
    expect(s.calls()).toBe(3);
  });

  it('times out a hanging server and reports it unavailable', async () => {
    const s = await fakeOsrm(() => {}); // never answers
    const started = Date.now();
    await expect(osrmRequest('/route/v1/driving/1,1;2,2', { baseUrl: s.baseUrl, timeoutMs: 200, retries: 1 })).rejects.toMatchObject({
      status: 503,
      code: 'OSRM_UNAVAILABLE',
    });
    expect(Date.now() - started).toBeLessThan(3000);
    expect(s.calls()).toBe(2);
  });

  it('reports a refused connection as unavailable', async () => {
    await expect(osrmRequest('/x', { baseUrl: 'http://127.0.0.1:1', timeoutMs: 500, retries: 1 })).rejects.toMatchObject({ code: 'OSRM_UNAVAILABLE' });
  });

  it('does not retry a real "no route" answer', async () => {
    const s = await fakeOsrm((_n, res) => json(res, 400, { code: 'NoRoute', message: 'Impossible route' }));
    await expect(osrmRequest('/route/v1/driving/1,1;2,2', { baseUrl: s.baseUrl, timeoutMs: 1000, retries: 2 })).rejects.toMatchObject({
      status: 422,
      code: 'ROUTE_NOT_FOUND',
    });
    expect(s.calls()).toBe(1);
  });

  it('road-name lookup never throws', async () => {
    await expect(nearestRoadName({ latitude: 13.75, longitude: 100.5 }, { baseUrl: 'http://127.0.0.1:1', timeoutMs: 200, retries: 0 })).resolves.toBeNull();
  });
});
