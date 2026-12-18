/// <reference lib="webworker" />
// Service worker: app-shell precache for offline start, SPA navigation fallback, and Background
// Sync of the GPS queue (Chromium/Android). Map tiles are NOT cached (OSM tile usage policy).
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { flushQueue } from './features/gps/sync';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
// Offline: any app route opens the cached shell; /api is never served from cache.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), { denylist: [/^\/api\//] }));

self.addEventListener('sync', (event) => {
  const e = event as ExtendableEvent & { tag: string };
  if (e.tag !== 'mileage-sync') return;
  e.waitUntil(
    flushQueue().then((r) => {
      if (r.offline) throw new Error('still offline'); // the browser retries the sync later
    }),
  );
});
