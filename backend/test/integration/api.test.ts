import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';

let app: Express;
let A: ReturnType<typeof request.agent>; // admin, first user
let B: ReturnType<typeof request.agent>; // second user
let vehicleA: number;
let vehicleB: number;

const M_PER_DEG_LAT = 111_195.08;
/** GPS points driving north from 13.75,100.5: `n` points `stepM` apart, `stepS` seconds apart. */
function drive(startIso: string, n: number, opts: { stepM?: number; stepS?: number; fromM?: number; fromS?: number; accuracy?: number } = {}) {
  const { stepM = 100, stepS = 5, fromM = 0, fromS = 1, accuracy = 8 } = opts;
  const t0 = Date.parse(startIso);
  return Array.from({ length: n }, (_, i) => ({
    clientPointId: randomUUID(),
    latitude: 13.75 + (fromM + i * stepM) / M_PER_DEG_LAT,
    longitude: 100.5,
    accuracy,
    speed: 20,
    heading: 0,
    recordedAt: new Date(t0 + (fromS + i * stepS) * 1000).toISOString(),
    segmentStart: i === 0 && fromM === 0,
  }));
}

/** Test setup only: move a fresh trip's start into the past so long drives have past timestamps. */
async function backdate(tripId: number, seconds: number) {
  const { pool } = await import('../../src/db/pool.js');
  await pool.query('UPDATE trips SET start_time = start_time - INTERVAL ? SECOND WHERE id = ?', [seconds, tripId]);
  return (await A.get(`/api/trips/${tripId}`)).body as { id: number; startTime: string; tripNumber: string };
}

async function startTrip(agent = A, vehicleId = vehicleA) {
  const res = await agent.post('/api/trips/start').send({ vehicleId, purpose: 'พบลูกค้า' });
  expect(res.status).toBe(201);
  return res.body as { id: number; startTime: string; tripNumber: string };
}

beforeAll(async () => {
  const { createApp } = await import('../../src/app.js');
  app = createApp();
  A = request.agent(app);
  B = request.agent(app);
});

afterAll(async () => {
  const { pool } = await import('../../src/db/pool.js');
  await pool.end();
});

describe('auth', () => {
  it('first user registers as ADMIN; registration then closes', async () => {
    expect((await request(app).get('/api/auth/registration')).body).toEqual({ open: true, firstUser: true });
    const res = await A.post('/api/auth/register').send({ name: 'Admin', email: 'Admin@Example.com', password: 'correct-horse-1' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'admin@example.com', role: 'ADMIN' });
    expect(res.headers['set-cookie'][0]).toMatch(/mt_session=.*HttpOnly.*SameSite=Strict/i);
    expect(res.body.user.password_hash).toBeUndefined();

    const closed = await B.post('/api/auth/register').send({ name: 'Bob', email: 'bob@example.com', password: 'bob-password-1' });
    expect(closed.status).toBe(403);
    expect(closed.body.error.code).toBe('REGISTRATION_CLOSED');
  });

  it('only an admin can open registration', async () => {
    expect((await request(app).get('/api/admin/settings')).status).toBe(401);
    const res = await A.put('/api/admin/settings').send({ registration_enabled: 'true' });
    expect(res.status).toBe(200);
    const bob = await B.post('/api/auth/register').send({ name: 'Bob', email: 'bob@example.com', password: 'bob-password-1' });
    expect(bob.status).toBe(201);
    expect(bob.body.user.role).toBe('USER');
    expect((await B.put('/api/admin/settings').send({ registration_enabled: 'false' })).status).toBe(403);
    expect((await A.put('/api/admin/settings').send({ gps_max_speed_kmh: 5000 })).status).toBe(400);
    expect((await A.put('/api/admin/settings').send({ nonsense: '1' })).status).toBe(400);
  });

  it('rejects duplicates, bad passwords and missing sessions', async () => {
    await A.put('/api/admin/settings').send({ registration_enabled: 'true' });
    const dup = await request(app).post('/api/auth/register').send({ name: 'X', email: 'bob@example.com', password: 'whatever-123' });
    expect(dup.status).toBe(409);
    await A.put('/api/admin/settings').send({ registration_enabled: 'false' });
    expect((await request(app).post('/api/auth/login').send({ email: 'bob@example.com', password: 'wrong-password' })).status).toBe(401);
    expect((await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'wrong-password' })).status).toBe(401);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Cookie', 'mt_session=forged.token.value')).status).toBe(401);
    const login = await B.post('/api/auth/login').send({ email: 'BOB@example.com', password: 'bob-password-1' });
    expect(login.status).toBe(200);
    expect((await B.get('/api/auth/me')).body.user.email).toBe('bob@example.com');
  });

  it('validates input', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: '', email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('saves, validates and clears the LINE user ID', async () => {
    const { name } = (await A.get('/api/auth/me')).body.user;
    const id = `U${'ab'.repeat(16)}`;
    expect((await A.put('/api/auth/me').send({ name, lineUserId: id })).body.user.lineUserId).toBe(id);
    expect((await A.get('/api/auth/me')).body.user.lineUserId).toBe(id);
    expect((await A.put('/api/auth/me').send({ name, lineUserId: 'my-line-name' })).status).toBe(400);
    expect((await A.put('/api/auth/me').send({ name })).body.user.lineUserId).toBe(id); // omitted = unchanged
    expect((await A.put('/api/auth/me').send({ name, lineUserId: '' })).body.user.lineUserId).toBeNull();
  });

  it('changing the password revokes older sessions', async () => {
    const C = request.agent(app);
    await C.post('/api/auth/login').send({ email: 'bob@example.com', password: 'bob-password-1' });
    expect((await B.post('/api/auth/change-password').send({ currentPassword: 'bob-password-1', newPassword: 'bob-password-2' })).status).toBe(200);
    expect((await C.get('/api/auth/me')).status).toBe(401); // old token revoked
    expect((await B.get('/api/auth/me')).status).toBe(200); // B got a fresh cookie
  });
});

describe('vehicles', () => {
  it('CRUD with ownership', async () => {
    const created = await A.post('/api/vehicles').send({ vehicleName: 'Honda City', licensePlate: 'กข 1234' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ vehicleType: 'PERSONAL_CAR', isActive: true });
    vehicleA = created.body.id;
    vehicleB = (await B.post('/api/vehicles').send({ vehicleName: 'Toyota Yaris', licensePlate: '1กก 999' })).body.id;

    expect((await A.put(`/api/vehicles/${vehicleA}`).send({ vehicleName: 'Honda City RS', licensePlate: 'กข 1234' })).body.vehicleName).toBe('Honda City RS');
    expect((await A.get('/api/vehicles')).body.pagination.total).toBe(1);
    expect((await B.get(`/api/vehicles/${vehicleA}`)).status).toBe(404);
    expect((await B.put(`/api/vehicles/${vehicleA}`).send({ vehicleName: 'x', licensePlate: 'x' })).status).toBe(404);
    expect((await A.post('/api/vehicles').send({ vehicleName: 'Bike', licensePlate: 'x', vehicleType: 'MOTORCYCLE' })).status).toBe(400);

    const temp = (await A.post('/api/vehicles').send({ vehicleName: 'Old', licensePlate: 'old' })).body.id;
    expect((await A.delete(`/api/vehicles/${temp}`)).status).toBe(204);
    expect((await A.get(`/api/vehicles/${temp}`)).status).toBe(404);
  });
});

describe('trips, GPS and distance', () => {
  let trip: { id: number; startTime: string; tripNumber: string };

  it('starts one active trip per user', async () => {
    trip = await startTrip();
    expect(trip.tripNumber).toMatch(/^TRP-\d{8}-\d{6}$/);
    const second = await A.post('/api/trips/start').send({ vehicleId: vehicleA });
    expect(second.status).toBe(409);
    expect(second.body.error).toMatchObject({ code: 'ACTIVE_TRIP_EXISTS', details: { tripId: trip.id } });
    expect((await A.get('/api/trips/active')).body.trip.id).toBe(trip.id);
    expect((await B.post('/api/trips/start').send({ vehicleId: vehicleA })).status).toBe(404); // not B's vehicle
  });

  it('stores a batch, computes actual distance on the server, and is idempotent', async () => {
    const points = drive(trip.startTime, 21); // 20 x 100 m
    const first = await A.post(`/api/trips/${trip.id}/locations/batch`).send({ points, tracking: true });
    expect(first.status).toBe(200);
    expect(first.body.ackedIds).toHaveLength(21);
    expect(first.body.summary).toEqual({ accepted: 21, rejected: 0, flagged: 0 });
    expect(first.body.trip.actualDistanceKm).toBe('2.000');

    const replay = await A.post(`/api/trips/${trip.id}/locations/batch`).send({ points, tracking: true });
    expect(replay.body.ackedIds).toHaveLength(21);
    expect(replay.body.summary).toEqual({ accepted: 0, rejected: 0, flagged: 0 });
    expect(replay.body.trip.actualDistanceKm).toBe('2.000');
  });

  it('keeps invalid points for audit without counting them', async () => {
    const [p1, p2] = drive(trip.startTime, 2, { fromM: 2100, fromS: 106 });
    const blurry = { ...drive(trip.startTime, 1, { fromM: 2050, fromS: 103 })[0], accuracy: 80 };
    const sameTime = { ...p1, clientPointId: 'ffffffff-ffff-4fff-bfff-ffffffffffff', latitude: p1.latitude + 0.01 }; // sorts after p1
    const res = await A.post(`/api/trips/${trip.id}/locations/batch`).send({ points: [p1, p2, blurry, sameTime] });
    expect(res.body.summary).toEqual({ accepted: 2, rejected: 2, flagged: 0 });
    expect(res.body.trip.actualDistanceKm).toBe('2.200');

    const track = (await A.get(`/api/trips/${trip.id}/track`)).body;
    expect(track.stats).toEqual({ total: 25, accepted: 23, rejected: 2, flagged: 0 });
    expect(track.points.filter((p: { reason: string }) => p.reason).map((p: { reason: string }) => p.reason).sort()).toEqual([
      'DUPLICATE_TIMESTAMP',
      'LOW_ACCURACY',
    ]);
  });

  it('rejects malformed batches and other users', async () => {
    expect((await A.post(`/api/trips/${trip.id}/locations/batch`).send({ points: [] })).status).toBe(400);
    const bad = { ...drive(trip.startTime, 1)[0], latitude: 123 };
    expect((await A.post(`/api/trips/${trip.id}/locations/batch`).send({ points: [bad] })).status).toBe(400);
    expect((await B.post(`/api/trips/${trip.id}/locations/batch`).send({ points: drive(trip.startTime, 1) })).status).toBe(404);
    expect((await B.get(`/api/trips/${trip.id}`)).status).toBe(404);
    expect((await B.get(`/api/trips/${trip.id}/track`)).status).toBe(404);
  });

  it('pauses, resumes and stops with idempotent replays', async () => {
    expect((await A.post(`/api/trips/${trip.id}/pause`)).body.status).toBe('PAUSED');
    expect((await A.post(`/api/trips/${trip.id}/pause`)).status).toBe(200); // replay = no-op
    expect((await A.post(`/api/trips/${trip.id}/resume`)).body.status).toBe('RECORDING');
    const stopped = await A.post(`/api/trips/${trip.id}/stop`).send({ at: new Date().toISOString() });
    expect(stopped.body).toMatchObject({ status: 'COMPLETED', actualDistanceKm: '2.200' });
    expect(stopped.body.endLocation).not.toBeNull();
    expect(stopped.body.totalDurationSeconds).toBeGreaterThanOrEqual(0);
    expect((await A.post(`/api/trips/${trip.id}/stop`)).status).toBe(200);
    const invalid = await A.post(`/api/trips/${trip.id}/resume`);
    expect(invalid.status).toBe(409);
    expect(invalid.body.error.code).toBe('INVALID_TRANSITION');
    expect((await A.get('/api/trips/active')).body.trip).toBeNull();
  });

  it('never joins points across a GPS gap', async () => {
    const t = await backdate((await startTrip()).id, 600);
    const before = drive(t.startTime, 3); // 200 m
    const after = drive(t.startTime, 3, { fromM: 5000, fromS: 400 }); // 5 km away after a 390 s gap
    const res = await A.post(`/api/trips/${t.id}/locations/batch`).send({ points: [...after, ...before] }); // also out of order
    expect(res.body.trip.actualDistanceKm).toBe('0.400');
    const track = (await A.get(`/api/trips/${t.id}/track`)).body;
    expect(track.segments).toHaveLength(2);
    expect(track.gaps[0].seconds).toBe(389); // 11 s -> 400 s
    await A.post(`/api/trips/${t.id}/cancel`);
    expect((await A.get(`/api/trips/${t.id}`)).body.status).toBe('CANCELLED');

    // GPS retention: old points are deleted, the trip keeps its distance, late uploads cannot reset it
    const { pool } = await import('../../src/db/pool.js');
    const { purgeOldLocations } = await import('../../src/services/tripService.js');
    await pool.query('UPDATE trips SET end_time = end_time - INTERVAL 40 DAY WHERE id = ?', [t.id]);
    expect(await purgeOldLocations(30)).toBe(6);
    expect((await A.get(`/api/trips/${t.id}/track`)).body.stats.total).toBe(0);
    const late = await A.post(`/api/trips/${t.id}/locations/batch`).send({ points: drive(t.startTime, 2, { fromM: 9000, fromS: 30 }) });
    expect(late.body.ackedIds).toHaveLength(2);
    expect((await A.get(`/api/trips/${t.id}`)).body.actualDistanceKm).toBe('0.400');
  });

  it('marks silent trips INTERRUPTED and recovers when tracking resumes', async () => {
    const t = await startTrip();
    const { markInterruptedTrips } = await import('../../src/services/tripService.js');
    await new Promise((r) => setTimeout(r, 1100));
    expect((await markInterruptedTrips(1)).map((r) => Number(r.id))).toEqual([t.id]);
    expect((await A.get(`/api/trips/${t.id}`)).body.status).toBe('INTERRUPTED');
    // An unfinished trip past the limit is flagged once for the LINE "forgot to stop?" reminder (limit 0 h here)
    const { markLongTrips } = await import('../../src/services/tripService.js');
    expect((await markLongTrips(0)).map((r) => Number(r.id))).toContain(t.id);
    expect((await markLongTrips(0)).map((r) => Number(r.id))).not.toContain(t.id);
    // An offline flush that is not tracking does not change the status
    await A.post(`/api/trips/${t.id}/locations/batch`).send({ points: drive(t.startTime, 2), tracking: false });
    expect((await A.get(`/api/trips/${t.id}`)).body.status).toBe('INTERRUPTED');
    const res = await A.post(`/api/trips/${t.id}/locations/batch`).send({ points: drive(t.startTime, 2, { fromM: 300, fromS: 60 }), tracking: true });
    expect(res.body.trip.status).toBe('RECORDING');
    await A.post(`/api/trips/${t.id}/stop`);
  });

  it('filters and searches trip history', async () => {
    const all = (await A.get('/api/trips?pageSize=2')).body;
    expect(all.pagination).toMatchObject({ page: 1, pageSize: 2, total: 3 });
    expect(all.data).toHaveLength(2);
    expect((await A.get('/api/trips?status=CANCELLED')).body.data).toHaveLength(1);
    expect((await A.get(`/api/trips?q=${trip.tripNumber.slice(-6)}`)).body.data[0].id).toBe(trip.id);
    expect((await A.get('/api/trips?status=BOGUS')).status).toBe(400);
    expect((await B.get('/api/trips')).body.pagination.total).toBe(0);
  });

  it('degrades route estimates when OSRM is unavailable, without touching actual km', async () => {
    const res = await A.post(`/api/trips/${trip.id}/route-estimate`).send({});
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('OSRM_NOT_CONFIGURED');
    expect((await A.get(`/api/trips/${trip.id}`)).body.actualDistanceKm).toBe('2.200');
  });
});

describe('expenses', () => {
  let trip100: { id: number; startTime: string; tripNumber: string };
  let expenseId: number;

  it('100 km x 5.00 THB = 500.00 THB, calculated by the backend', async () => {
    trip100 = await backdate((await startTrip()).id, 2 * 3600);
    const points = drive(trip100.startTime, 1001); // 1000 x 100 m = 100 km at 72 km/h
    for (let i = 0; i < points.length; i += 500) {
      const res = await A.post(`/api/trips/${trip100.id}/locations/batch`).send({ points: points.slice(i, i + 500), tracking: true });
      expect(res.status).toBe(200);
    }
    const stopped = await A.post(`/api/trips/${trip100.id}/stop`);
    expect(stopped.body.status).toBe('COMPLETED');
  });

  it('sends the trip summary to the owner\'s LINE, only if they saved a LINE ID', async () => {
    const http = await import('node:http');
    const bodies: { to: string; messages: { text: string }[] }[] = [];
    const server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => { bodies.push(JSON.parse(raw)); res.end('{}'); });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const line = { url: `http://127.0.0.1:${(server.address() as { port: number }).port}/push`, token: 'tok', timeoutMs: 2000 };
    const lineId = `U${'0f'.repeat(16)}`;
    const { name } = (await A.get('/api/auth/me')).body.user;
    await A.put('/api/auth/me').send({ name, lineUserId: lineId });
    const { notifyTripFinished } = await import('../../src/services/lineService.js');
    await notifyTripFinished(trip100.id, line);
    await A.put('/api/auth/me').send({ name, lineUserId: '' });
    await notifyTripFinished(trip100.id, line); // owner has no LINE ID now: nothing is sent
    server.close();
    expect(bodies).toHaveLength(1);
    expect(bodies[0].to).toBe(lineId);
    const text = bodies[0].messages[0].text;
    expect(text).toContain(`จบทริป ${trip100.tripNumber}`);
    expect(text).toContain('13.75000, 100.50000 →'); // no Longdo/OSRM in tests: coordinates stand in for names
    expect(text).toContain('ระยะทางจริง 100.000 กม.');
    expect(text).toContain('ค่าเบิก 500.00 บาท (5.00 บาท/กม.)');
  });

  it('only completed trips get an expense', async () => {
    const t = await startTrip();
    expect((await A.post(`/api/trips/${t.id}/expense`)).body.error.code).toBe('TRIP_NOT_COMPLETED');
    await A.post(`/api/trips/${t.id}/cancel`);
  });

  it('creates exactly one expense per trip with a rate snapshot', async () => {
    const trip = (await A.get('/api/trips?status=COMPLETED')).body.data.find((x: { actualDistanceKm: string }) => x.actualDistanceKm === '2.200');
    const res = await A.post(`/api/trips/${trip.id}/expense`).send({ totalAmount: '999999.00' }); // client amount is ignored
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'DRAFT', actualDistanceKm: '2.200', ratePerKm: '5.00', totalAmount: '11.00', currency: 'THB' });
    expenseId = res.body.id;
    const dup = await A.post(`/api/trips/${trip.id}/expense`);
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EXPENSE_EXISTS');
    expect((await B.post(`/api/trips/${trip.id}/expense`)).status).toBe(404);
    expect((await B.get(`/api/expenses/${expenseId}`)).status).toBe(404);
  });

  it('follows late GPS uploads while DRAFT, freezes once RECORDED', async () => {
    const expense = (await A.get(`/api/expenses/${expenseId}`)).body;
    const t = (await A.get(`/api/trips/${expense.tripId}`)).body;
    // a late point recorded before the trip ended, 100 m further
    const late = drive(t.startTime, 1, { fromM: 2300, fromS: 116 });
    await A.post(`/api/trips/${t.id}/locations/batch`).send({ points: late });
    const draft = (await A.get(`/api/expenses/${expenseId}`)).body;
    expect(draft).toMatchObject({ actualDistanceKm: '2.300', totalAmount: '11.50' });
    expect(draft.auditLogs.map((a: { action: string }) => a.action)).toEqual(['CREATED', 'RECALCULATED']);

    const recorded = await A.post(`/api/expenses/${expenseId}/record`);
    expect(recorded.body).toMatchObject({ status: 'RECORDED', totalAmount: '11.50' });
    expect(recorded.body.recordedAt).not.toBeNull();
    expect((await A.put(`/api/expenses/${expenseId}`).send({ note: 'x' })).status).toBe(409);
  });

  it('cancels and reopens with an audit trail', async () => {
    const t = await A.get(`/api/expenses/${expenseId}`);
    expect((await A.post(`/api/expenses/${expenseId}/cancel`)).body.status).toBe('CANCELLED');
    const reopened = await A.post(`/api/trips/${t.body.tripId}/expense`);
    expect(reopened.status).toBe(201);
    expect(reopened.body).toMatchObject({ id: expenseId, status: 'DRAFT', totalAmount: '11.50' });
    const edited = await A.put(`/api/expenses/${expenseId}`).send({ note: 'ประชุมลูกค้า' });
    expect(edited.body.note).toBe('ประชุมลูกค้า');
    expect(edited.body.auditLogs.map((a: { action: string }) => a.action)).toEqual(['CREATED', 'RECALCULATED', 'RECORDED', 'CANCELLED', 'REOPENED', 'UPDATED']);
  });

  it('the 100 km trip costs exactly 500.00 THB', async () => {
    const res = await A.post(`/api/trips/${trip100.id}/expense`);
    expect(res.body).toMatchObject({ actualDistanceKm: '100.000', ratePerKm: '5.00', totalAmount: '500.00' });
  });

  it('a new rate applies to new trips only; old expenses keep their rate', async () => {
    const old = (await A.get('/api/expenses?status=DRAFT')).body.data.find((e: { totalAmount: string }) => e.totalAmount === '500.00');
    expect((await B.post('/api/admin/mileage-rates').send({ ratePerKm: '6.00', effectiveFrom: new Date().toISOString() })).status).toBe(403);
    const rate = await A.post('/api/admin/mileage-rates').send({ ratePerKm: '6.00', effectiveFrom: new Date().toISOString() });
    expect(rate.status).toBe(201);
    await new Promise((r) => setTimeout(r, 20));

    const t = await startTrip();
    await A.post(`/api/trips/${t.id}/locations/batch`).send({ points: drive(t.startTime, 11) }); // 1 km
    await A.post(`/api/trips/${t.id}/stop`);
    const fresh = await A.post(`/api/trips/${t.id}/expense`);
    expect(fresh.body).toMatchObject({ actualDistanceKm: '1.000', ratePerKm: '6.00', totalAmount: '6.00' });
    expect((await A.get(`/api/expenses/${old.id}`)).body).toMatchObject({ ratePerKm: '5.00', totalAmount: '500.00' });
    expect((await A.get('/api/config')).body.currentRate.ratePerKm).toBe('6.00');
  });

  it('accepts real receipts only', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f80f0000010101005c1b2a0f0000000049454e44ae426082', 'hex');
    const ok = await A.post(`/api/expenses/${expenseId}/attachments`).attach('file', png, { filename: 'ใบเสร็จ.png', contentType: 'image/png' });
    expect(ok.status).toBe(201);
    const att = ok.body.attachments[0];
    expect(att).toMatchObject({ fileName: 'ใบเสร็จ.png', mimeType: 'image/png', fileSize: png.length });

    const fake = await A.post(`/api/expenses/${expenseId}/attachments`).attach('file', Buffer.from('<script>alert(1)</script>'), {
      filename: 'evil.png',
      contentType: 'image/png',
    });
    expect(fake.status).toBe(415);
    const dl = await A.get(`/api/expenses/${expenseId}/attachments/${att.id}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(dl.status).toBe(200);
    expect(dl.headers["content-type"]).toBe("image/png");
    expect(dl.body.toString("hex")).toBe(png.toString("hex"));
    expect((await B.get(`/api/expenses/${expenseId}/attachments/${att.id}`)).status).toBe(404);
    expect((await A.delete(`/api/expenses/${expenseId}/attachments/${att.id}`)).status).toBe(204);
  });
});

describe('check-ins', () => {
  it('records check-ins on own trips only', async () => {
    const trip = (await A.get('/api/trips?status=COMPLETED')).body.data[0];
    const c = await A.post('/api/checkins').send({ tripId: trip.id, locationName: 'สำนักงานลูกค้า', latitude: 13.75, longitude: 100.5, accuracy: 9 });
    expect(c.status).toBe(201);
    expect((await A.get(`/api/trips/${trip.id}/checkins`)).body.data).toHaveLength(1);
    expect((await B.post('/api/checkins').send({ tripId: trip.id, locationName: 'x', latitude: 1, longitude: 1 })).status).toBe(404);
    expect((await B.get('/api/checkins')).body.data).toHaveLength(0);
  });
});

describe('reports', () => {
  // Not cancelled: 2.3 km + 0.4 km (interrupted, then stopped) + 100 km + 1 km. Expenses: 11.50 + 500.00 + 6.00.
  it('dashboard shows real totals', async () => {
    const d = (await A.get('/api/reports/dashboard')).body;
    expect(d.totals).toEqual({ trips: 4, distanceKm: '103.700', expenseAmount: '517.50', recordedAmount: '0.00' });
    expect(d.activeTrip).toBeNull();
    expect(d.recentTrips.length).toBeGreaterThan(0);
    expect(d.tripStats.byStatus).toMatchObject({ COMPLETED: 4, CANCELLED: 2 });
    expect(d.dailyMileage.length).toBeGreaterThan(0);
    expect((await B.get('/api/reports/dashboard')).body.totals.trips).toBe(0);
  });

  it('period, vehicle and expense reports agree', async () => {
    const year = new Date().getFullYear();
    const y = (await A.get(`/api/reports/yearly`)).body;
    expect(y.totals.distanceKm).toBe('103.700');
    const m = (await A.get(`/api/reports/monthly?year=${year}`)).body;
    expect(m.rows.length).toBeGreaterThan(0);
    const wk = (await A.get('/api/reports/weekly')).body;
    expect(wk.totals).toEqual(y.totals);
    for (const r of wk.rows) expect(new Date(`${r.period}T00:00:00Z`).getUTCDay()).toBe(1); // labelled by Monday
    const v = (await A.get('/api/reports/mileage')).body.vehicles;
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ vehicleId: vehicleA, distanceKm: '103.700' });
    const e = (await A.get('/api/reports/expense')).body.byStatus;
    expect(e).toEqual([{ status: 'DRAFT', expenses: 3, distanceKm: '103.300', amount: '517.50' }]);
    expect((await A.get('/api/reports/daily?from=2026-13-01')).status).toBe(400);
  });

  it('exports CSV with a BOM for Excel and no formula injection', async () => {
    await A.post('/api/trips/start').send({ vehicleId: vehicleA, purpose: '=HYPERLINK("http://evil")' });
    const res = await A.get('/api/reports/export?type=trips');
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.text.charCodeAt(0)).toBe(0xfeff);
    expect(res.text).toContain('Trip number,Start,End');
    expect(res.text).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(res.text).not.toContain(',=HYPERLINK');
    const exp = await A.get('/api/reports/export?type=expenses');
    expect(exp.text.split('\r\n').filter(Boolean)).toHaveLength(4); // header + 3
  });

  it('weekly report splits Monday to Sunday in Thai time', async () => {
    // UTC 2026-12-13 16:30 = Sun 23:30 in Bangkok (week of Mon 7 Dec); 17:30 = Mon 00:30 (week of Mon 14 Dec)
    const { pool } = await import('../../src/db/pool.js');
    for (const start of ['2026-12-13 16:30:00', '2026-12-13 17:30:00']) {
      const trip = (await B.post('/api/trips/start').send({ vehicleId: vehicleB })).body;
      await pool.query('UPDATE trips SET start_time = ? WHERE id = ?', [start, trip.id]);
      await B.post(`/api/trips/${trip.id}/stop`).send({});
    }
    const wk = (await B.get('/api/reports/weekly?from=2026-12-01&to=2026-12-31')).body;
    expect(wk.rows.map((r: { period: string; trips: number }) => [r.period, r.trips])).toEqual([['2026-12-07', 1], ['2026-12-14', 1]]);
    const csv = (await B.get('/api/reports/export?type=week&from=2026-12-01&to=2026-12-31')).text;
    expect(csv).toContain('2026-12-07 to 2026-12-13,1,');
  });
});
