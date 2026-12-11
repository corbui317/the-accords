import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'apps/server/test/*.test.ts',
      'apps/web/test/sw.test.ts',
      'apps/web/test/new-game.test.tsx',
    ],
  },
});
