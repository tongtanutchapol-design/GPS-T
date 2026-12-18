import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // Own service worker (src/sw.ts) so it can share the offline GPS queue code with the app.
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.ts',
      // 'prompt' = a new version waits until the app is closed: never reloads the page mid-trip.
      registerType: 'prompt',
      injectRegister: false, // registered in src/main.tsx (skipped inside the Android app)
      injectManifest: { globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'] },
      manifest: {
        name: 'Mileage Tracker',
        short_name: 'Mileage',
        description: 'บันทึกการเดินทางด้วย GPS และคำนวณค่าเบิกเดินทาง',
        lang: 'th',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait',
        theme_color: '#2563EB',
        background_color: '#F8FAFC',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  server: {
    proxy: { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:3000', changeOrigin: false } },
  },
  preview: {
    proxy: { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:3000', changeOrigin: false } },
  },
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
