// End-to-end: real API + real MySQL (backend/test/e2e-server.ts) and the built PWA (vite preview).
// Run: npm run build && npx playwright test
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 240_000,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'], // mobile viewport: bottom navigation, touch
    baseURL: 'http://127.0.0.1:4173',
    locale: 'th-TH',
    timezoneId: 'Asia/Bangkok',
    permissions: ['geolocation'],
    geolocation: { latitude: 13.75, longitude: 100.5, accuracy: 8 },
    serviceWorkers: 'allow',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npx tsx test/e2e-server.ts',
      cwd: '../backend',
      url: 'http://127.0.0.1:3100/api/health',
      timeout: 600_000,
      env: { PORT: '3100' },
      stdout: 'pipe',
    },
    {
      command: 'npx vite preview --port 4173 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:4173',
      env: { API_URL: 'http://127.0.0.1:3100' },
    },
  ],
});
