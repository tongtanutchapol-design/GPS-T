import { test, expect, type Page, type BrowserContext } from '@playwright/test';

const M_PER_DEG_LAT = 111_195.08;
const at = (northM: number) => ({ latitude: 13.75 + northM / M_PER_DEG_LAT, longitude: 100.5, accuracy: 8 });

/** Moves the emulated GPS north in 100 m steps, waiting past the app's 5 s point interval. */
async function drive(context: BrowserContext, page: Page, fromM: number, steps: number) {
  for (let i = 1; i <= steps; i++) {
    await context.setGeolocation(at(fromM + i * 100));
    await page.waitForTimeout(5600);
  }
  return fromM + steps * 100;
}

/** GPS points still waiting in the browser's IndexedDB queue. */
const pending = (page: Page) => page.evaluate(() => {
  return new Promise<number>((resolve) => {
    const req = indexedDB.open('mileage-tracker');
    req.onsuccess = () => {
      const c = req.result.transaction('points').objectStore('points').count();
      c.onsuccess = () => resolve(c.result);
    };
  });
});

/** Exact decimal check the same way the backend does it: km (3 dp) x 5.00, half-up to 2 dp. */
const expected = (km: string) => {
  const milli = BigInt(km.replace('.', ''));
  const satang = (milli * 500n * 2n + 1000n) / 2000n;
  return `${satang / 100n}.${String(satang % 100n).padStart(2, '0')}`;
};

test('a full trip: register, vehicle, GPS tracking, offline queue, sync, stop, expense, reports', async ({ page, context }) => {
  page.on('dialog', (d) => d.accept());

  // First user registers and becomes the admin
  await page.goto('/');
  await expect(page).toHaveURL(/\/login/);
  await page.getByRole('link', { name: 'สร้างบัญชีผู้ดูแลระบบ' }).click();
  await page.getByLabel('ชื่อ').fill('สมชาย ใจดี');
  await page.getByLabel('อีเมล').fill('somchai@example.com');
  await page.getByLabel('รหัสผ่าน (อย่างน้อย 8 ตัวอักษร)').fill('very-secret-1');
  await page.getByLabel('ยืนยันรหัสผ่าน').fill('very-secret-1');
  await page.getByRole('button', { name: 'สมัครสมาชิก' }).click();
  await expect(page).toHaveURL(/\/vehicles/);

  // Vehicle
  await page.getByRole('button', { name: 'เพิ่มรถ' }).click();
  await page.getByLabel('ชื่อรถ').fill('Honda City');
  await page.getByLabel('ทะเบียน').fill('กข 1234');
  await page.getByRole('button', { name: 'บันทึก', exact: true }).click();
  await expect(page.getByText('Honda City')).toBeVisible();

  // PWA: service worker controls the page and the manifest is linked
  await page.goto('/track');
  expect(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => Boolean(r.active)))).toBe(true);
  expect(await page.evaluate(() => fetch('/manifest.webmanifest').then((r) => r.json()).then((m) => m.name))).toBe('Mileage Tracker');

  // Start a trip
  await page.getByLabel('วัตถุประสงค์').fill('พบลูกค้า');
  await page.getByRole('button', { name: 'เริ่มบันทึกการเดินทาง' }).click();
  await expect(page.getByText('กำลังบันทึก').first()).toBeVisible();

  // Drive 500 m online, then wait for the periodic sync (every 15 s)
  let pos = await drive(context, page, 0, 5);
  await expect(page.getByText(/0\.[3-5]\d\d km/).first()).toBeVisible({ timeout: 25_000 });

  // Lose the connection: points stay in IndexedDB
  await context.setOffline(true);
  pos = await drive(context, page, pos, 3);
  await expect(page.getByText('ออฟไลน์').first()).toBeVisible();
  expect(await pending(page)).toBeGreaterThanOrEqual(2);

  // Back online: the queue drains and the server distance grows
  await context.setOffline(false);
  await expect.poll(() => pending(page), { timeout: 30_000 }).toBe(0);
  await expect(page.getByText(/0\.[6-8]\d\d km/).first()).toBeVisible({ timeout: 30_000 });

  // Stop: lands on the trip detail with the server's actual distance
  await page.getByRole('button', { name: 'Stop Trip' }).click();
  await expect(page).toHaveURL(/\/trips\/\d+$/, { timeout: 30_000 });
  const tripId = page.url().split('/').pop();
  const trip = await (await page.request.get(`/api/trips/${tripId}`)).json();
  expect(trip.status).toBe('COMPLETED');
  expect(Number(trip.actualDistanceKm)).toBeGreaterThan(0.6);
  expect(Number(trip.actualDistanceKm)).toBeLessThanOrEqual(0.8);
  const track = await (await page.request.get(`/api/trips/${tripId}/track`)).json();
  expect(track.stats.accepted).toBeGreaterThanOrEqual(7);
  expect(track.estimatedRoute).toBeNull();

  // Expense = Actual KM x 5.00, computed by the backend
  await page.getByRole('button', { name: 'สร้างค่าเบิก' }).click();
  await expect(page).toHaveURL(/\/expenses\/\d+$/);
  const expense = await (await page.request.get(page.url().replace(/.*\/expenses\//, '/api/expenses/'))).json();
  expect(expense.ratePerKm).toBe('5.00');
  expect(expense.actualDistanceKm).toBe(trip.actualDistanceKm);
  expect(expense.totalAmount).toBe(expected(trip.actualDistanceKm));
  await page.getByRole('button', { name: /บันทึก \(Record\)/ }).click();
  await expect(page.getByText('บันทึกค่าเบิกแล้ว')).toBeVisible();

  // Dashboard and reports read the same real data
  await page.goto('/');
  await expect(page.getByText('ระยะทางวันนี้ (Actual)')).toBeVisible();
  const dash = await (await page.request.get('/api/reports/dashboard')).json();
  expect(dash.today.distanceKm).toBe(trip.actualDistanceKm);
  expect(dash.today.expenseAmount).toBe(expense.totalAmount);
  await page.goto('/reports');
  await expect(page.getByText('สรุปตามรถ (Vehicle Summary)')).toBeVisible();
  const csv = await page.request.get('/api/reports/export?type=trips');
  expect(await csv.text()).toContain(trip.tripNumber);

  // Offline app shell: a reload without network still opens the app from the service worker cache
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'เมนูหลัก' })).toBeVisible();
  await context.setOffline(false);
});
