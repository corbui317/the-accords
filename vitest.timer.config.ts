import { defineConfig } from 'vitest/config';

// The tests of the server's own timer (apps/web/test/timer), run by `npm run test:db` after the
// other database tests, on their own and with the minute timer on.
export default defineConfig({
  test: {
    include: ['apps/web/test/timer/*.test.ts'],
    globalSetup: ['apps/web/test/timer/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
