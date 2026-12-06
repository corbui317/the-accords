// Bundles the rules engine, the Europe Map and the order checks into one plain JavaScript file
// that the app server (Node) and the remaining Edge Functions (Deno) can import. Neither can read
// the TypeScript workspace packages directly, and this keeps the engine the single source of
// what is legal.
// Run: npm run build:functions. The output is committed; CI fails if it is stale.
import { execFileSync } from 'node:child_process';

execFileSync(
  'npx',
  [
    'rolldown',
    'scripts/function-entry/rules.ts',
    '--format',
    'esm',
    '--file',
    'supabase/functions/_shared/rules.js',
    '--minify=false',
  ],
  { stdio: 'inherit' },
);
console.log('wrote supabase/functions/_shared/rules.js');
