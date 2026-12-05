import { defineConfig } from 'vitest/config';

// Tests that run against local Supabase (`npm run db:start` first): `npm run test:db`.
export default defineConfig({
  test: {
    include: ['apps/web/test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
