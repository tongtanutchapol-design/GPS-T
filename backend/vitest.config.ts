import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/globalSetup.ts'],
    setupFiles: ['test/setupEnv.ts'],
    fileParallelism: false, // one shared real MySQL database
    testTimeout: 60_000,
    hookTimeout: 600_000, // first run downloads MySQL
  },
});
