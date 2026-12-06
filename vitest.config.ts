import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/*/test/**/*.test.ts',
      'supabase/functions/_shared/*.test.ts',
      'apps/server/test/*.test.ts',
      'apps/web/test/sw.test.ts',
      'scripts/*.test.mjs',
    ],
  },
});
