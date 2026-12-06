import { defineConfig } from 'vitest/config';

// Tests that run against the app server (`docker compose up --build -d` first): `npm run test:db`.
// Left out until their tickets move them off Supabase (they use test/legacy-supabase.ts):
// resolution and retreats/adjustments (#45), notifications (#46), second factor (#47) and the
// scheduler key (#51).
export default defineConfig({
  test: {
    include: ['apps/web/test/**/*.test.ts'],
    exclude: [
      'apps/web/test/resolution.test.ts',
      'apps/web/test/retreats-adjustments.test.ts',
      'apps/web/test/notifications.test.ts',
      'apps/web/test/second-factor.test.ts',
      'apps/web/test/scheduler-key.test.ts',
    ],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
