// Local development only: store the Supabase CLI's local secret key in Vault as `scheduler_key`,
// the key the database sends to the scheduled Edge Functions (ADR 0008). It is read from
// `supabase status` instead of being written in seed.sql, so no key-shaped string is committed.
// Production stores its own `scheduler` key, see docs/setup.md.
import { execFileSync } from 'node:child_process';
import { parseStatus } from './parse-status.mjs';

const status = parseStatus(
  execFileSync('npx', ['supabase', 'status', '-o', 'json'], { encoding: 'utf8' }),
);
const key = status.SECRET_KEY;
if (!/^sb_secret_[A-Za-z0-9_-]+$/.test(key ?? ''))
  throw new Error('No local SECRET_KEY in supabase status');

const sql = `delete from vault.secrets where name = 'scheduler_key';
select vault.create_secret('${key}', 'scheduler_key');`;
execFileSync(
  'docker',
  [
    'exec',
    '-i',
    'supabase_db_the-accords',
    'psql',
    '-U',
    'postgres',
    '-v',
    'ON_ERROR_STOP=1',
    '-q',
  ],
  {
    input: sql,
    stdio: ['pipe', 'ignore', 'inherit'],
  },
);
console.log('Stored the local secret key in Vault as scheduler_key.');
