// Bundles the rules engine, the Europe Map and the order checks into one plain JavaScript file
// that the app server can import. Node cannot read the TypeScript workspace packages directly,
// and this keeps the engine the single source of what is legal.
// Run: npm run build:rules. The output is committed; CI fails if it is stale.
import { execFileSync } from 'node:child_process';

execFileSync(
  'npx',
  [
    'rolldown',
    'scripts/rules-entry/rules.ts',
    '--format',
    'esm',
    '--file',
    'apps/server/rules.js',
    '--minify=false',
  ],
  { stdio: 'inherit' },
);
console.log('wrote apps/server/rules.js');
