import type { CapacitorConfig } from '@capacitor/cli';

// The Android app opens the live site (same origin as the PWA: same session cookie, same API, web updates
// without a new APK). Only GPS is native, so a trip keeps recording with the screen off.
const url = process.env.MT_SERVER_URL;
if (!url || !/^https?:\/\/[^/]+\/?$/.test(url)) {
  throw new Error('Set MT_SERVER_URL to the site address, e.g. MT_SERVER_URL=https://mileage.example.com (see docs/ANDROID.md)');
}

const config: CapacitorConfig = {
  appId: 'app.mileagetracker',
  appName: 'Mileage Tracker',
  webDir: 'dist', // only offline.html is used from it: shown when the site cannot be reached
  server: { url, errorPath: 'offline.html', cleartext: url.startsWith('http://') },
  android: {
    // Required by the background GPS plugin: the newer bridge stops location callbacks after ~5 min in the background.
    useLegacyBridge: true,
    // The web app reads this to skip its service worker (see src/main.tsx).
    appendUserAgent: 'MileageTrackerAndroid',
  },
};

export default config;
