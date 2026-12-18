import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { longdoPlaceName } from '../../src/services/longdoService.js';

let server: http.Server | undefined;
afterEach(() => server?.close());

/** A stand-in for api.longdo.com/map/services/address; records each request URL. */
async function fakeLongdo(handler: (res: http.ServerResponse) => void) {
  const urls: URL[] = [];
  server = http.createServer((req, res) => {
    urls.push(new URL(req.url!, 'http://x'));
    handler(res);
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/map/services/address`, urls };
}
const json = (res: http.ServerResponse, status: number, body: unknown) =>
  res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
const clockTower = { latitude: 19.9071, longitude: 99.831 };

describe('Longdo place names', () => {
  it('builds "road subdistrict district" from the address answer', async () => {
    const f = await fakeLongdo((res) =>
      json(res, 200, { geocode: '570101', province: 'จ.เชียงราย', district: 'อ.เมืองเชียงราย', subdistrict: 'ต.เวียง', road: 'ถนนบรรพปราการ' }),
    );
    expect(await longdoPlaceName(clockTower, { url: f.url, key: 'k1', timeoutMs: 2000 })).toBe('ถนนบรรพปราการ ต.เวียง อ.เมืองเชียงราย');
    const q = f.urls[0].searchParams;
    expect([q.get('lon'), q.get('lat'), q.get('key'), q.get('locale')]).toEqual(['99.831000', '19.907100', 'k1', 'th']);
  });

  it('works without a road (rural point)', async () => {
    const f = await fakeLongdo((res) => json(res, 200, { district: 'อ.เมืองเชียงราย', subdistrict: 'ต.ดอยฮาง' }));
    expect(await longdoPlaceName(clockTower, { url: f.url, key: 'k', timeoutMs: 2000 })).toBe('ต.ดอยฮาง อ.เมืองเชียงราย');
  });

  it('sends nothing when no key is configured', async () => {
    const f = await fakeLongdo((res) => json(res, 200, {}));
    expect(await longdoPlaceName(clockTower, { url: f.url, timeoutMs: 2000 })).toBeNull();
    expect(f.urls).toHaveLength(0);
  });

  it('returns null on errors, quota pages, empty answers and timeouts', async () => {
    let f = await fakeLongdo((res) => json(res, 403, { error: 'invalid key' }));
    expect(await longdoPlaceName(clockTower, { url: f.url, key: 'k', timeoutMs: 2000 })).toBeNull();
    server!.close();
    f = await fakeLongdo((res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>quota exceeded</html>'));
    expect(await longdoPlaceName(clockTower, { url: f.url, key: 'k', timeoutMs: 2000 })).toBeNull();
    server!.close();
    f = await fakeLongdo((res) => json(res, 200, { road: '  ', subdistrict: null }));
    expect(await longdoPlaceName(clockTower, { url: f.url, key: 'k', timeoutMs: 2000 })).toBeNull();
    server!.close();
    f = await fakeLongdo(() => {}); // never answers
    expect(await longdoPlaceName(clockTower, { url: f.url, key: 'k', timeoutMs: 300 })).toBeNull();
  });
});
