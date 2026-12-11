import { defineConfig } from 'vitest/config';

// Tests that run against the app server (`docker compose up --build -d` first): `npm run test:db`.
export default defineConfig({
  test: {
    include: ['apps/web/test/**/*.test.ts'],
    // The timer's own tests run after these, on their own (vitest.timer.config.ts).
    exclude: ['apps/web/test/timer/**'],
    globalSetup: ['apps/web/test/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
