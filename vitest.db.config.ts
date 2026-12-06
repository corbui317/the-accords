import { defineConfig } from 'vitest/config';

// Tests that run against the app server (`docker compose up --build -d` first): `npm run test:db`.
// Left out until their tickets move them off Supabase (they use test/legacy-supabase.ts):
// the scheduler key (#51).
export default defineConfig({
  test: {
    include: ['apps/web/test/**/*.test.ts'],
    exclude: ['apps/web/test/scheduler-key.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
