import { defineConfig } from 'vitest/config';

// Tests that run against the app server (`docker compose up --build -d` first): `npm run test:db`.
export default defineConfig({
  test: {
    include: ['apps/web/test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
