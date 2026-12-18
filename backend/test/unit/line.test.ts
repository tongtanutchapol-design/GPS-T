import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { interruptedText, longTripText, pushLine, tripFinishedText } from '../../src/services/lineService.js';

let server: http.Server | undefined;
afterEach(() => server?.close());

/** A stand-in for api.line.me/v2/bot/message/push; records each request. */
async function fakeLine(status: number, delayMs = 0) {
  const calls: { auth?: string; body: { to: string; messages: { type: string; text: string }[] } }[] = [];
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      calls.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
      setTimeout(() => res.writeHead(status, { 'Content-Type': 'application/json' }).end('{}'), delayMs);
    });
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v2/bot/message/push`, calls };
}
const LINE_ID = `U${'a1'.repeat(16)}`;

describe('LINE push', () => {
  it('sends one text message to the user with the channel token', async () => {
    const f = await fakeLine(200);
    expect(await pushLine(LINE_ID, 'สวัสดี', { url: f.url, token: 'tok', timeoutMs: 2000 })).toBe(true);
    expect(f.calls).toEqual([{ auth: 'Bearer tok', body: { to: LINE_ID, messages: [{ type: 'text', text: 'สวัสดี' }] } }]);
  });

  it('sends nothing without a token or a recipient', async () => {
    const f = await fakeLine(200);
    expect(await pushLine(LINE_ID, 'x', { url: f.url, timeoutMs: 2000 })).toBe(false);
    expect(await pushLine(null, 'x', { url: f.url, token: 'tok', timeoutMs: 2000 })).toBe(false);
    expect(f.calls).toHaveLength(0);
  });

  it('reports failure without throwing (LINE error, timeout)', async () => {
    const bad = await fakeLine(429);
    expect(await pushLine(LINE_ID, 'x', { url: bad.url, token: 'tok', timeoutMs: 2000 })).toBe(false);
    server!.close();
    const slow = await fakeLine(200, 1500);
    expect(await pushLine(LINE_ID, 'x', { url: slow.url, token: 'tok', timeoutMs: 200 })).toBe(false);
  });
});

describe('LINE message texts', () => {
  const trip = {
    trip_number: 'TRP-20261218-0001',
    start_time: new Date('2026-12-18T01:15:00Z'), // 08:15 in Thailand
    end_time: new Date('2026-12-18T02:20:30Z'),
    total_duration_seconds: 3900,
    actual_distance_km: '12.345',
    start_location_name: 'ถนนบรรพปราการ ต.เวียง อ.เมืองเชียงราย',
    start_latitude: '19.9071',
    end_location_name: null,
    end_latitude: '19.95',
    end_longitude: '99.85',
  };

  it('summarises a finished trip in Thai time, with names or coordinates', () => {
    expect(tripFinishedText(trip, '61.73', '5.00')).toBe(
      [
        '✅ จบทริป TRP-20261218-0001',
        'ถนนบรรพปราการ ต.เวียง อ.เมืองเชียงราย → 19.95000, 99.85000',
        '08:15–09:20 · 1 ชม. 5 นาที',
        'ระยะทางจริง 12.345 กม.',
        'ค่าเบิก 61.73 บาท (5.00 บาท/กม.)',
      ].join('\n'),
    );
  });

  it('leaves out the amount when no rate applies', () => {
    expect(tripFinishedText(trip, null, null)).not.toContain('ค่าเบิก');
  });

  it('warns about lost GPS and long trips', () => {
    expect(interruptedText(trip, 10)).toContain('ไม่ได้รับ GPS เกิน 10 นาที');
    expect(longTripText(trip, 3)).toContain('เริ่ม 08:15 ผ่านไปกว่า 3 ชั่วโมง');
  });
});
