import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { admin, newPlayer, waitFor } from './legacy-supabase';
import { localSupabase } from '../e2e/support/local-supabase';

// The two functions the database calls on a schedule accept only a secret key on `apikey`.
const scheduled = ['resolve-phases', 'send-notifications'];

async function call(fn: string, headers: Record<string, string>) {
  const { url } = localSupabase();
  return fetch(`${url}/functions/v1/${fn}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: '{}',
  });
}

describe.each(scheduled)('%s', (fn) => {
  it('refuses a request with no key', async () => {
    expect((await call(fn, {})).status).toBe(401);
  });

  it('refuses a wrong key', async () => {
    const wrong = 'sb_secret_' + 'x'.repeat(31);
    expect((await call(fn, { apikey: wrong })).status).toBe(401);
    expect((await call(fn, { apikey: wrong, Authorization: `Bearer ${wrong}` })).status).toBe(401);
  });

  it('refuses a Player token', async () => {
    const ada = await newPlayer('Ada');
    const { publishableKey } = localSupabase();
    const token = (await ada.client.auth.getSession()).data.session?.access_token as string;
    expect((await call(fn, { apikey: token })).status).toBe(401);
    expect(
      (await call(fn, { apikey: publishableKey, Authorization: `Bearer ${token}` })).status,
    ).toBe(401);
  });

  it('refuses the publishable key', async () => {
    const { publishableKey } = localSupabase();
    expect((await call(fn, { apikey: publishableKey })).status).toBe(401);
    expect(
      (await call(fn, { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` }))
        .status,
    ).toBe(401);
  });

  it('accepts the secret key', async () => {
    const { secretKey } = localSupabase();
    expect((await call(fn, { apikey: secretKey })).status).toBe(200);
  });
});

// Runs SQL as the database owner in the local database container (the same way
// scripts/local-scheduler-key.mjs does); pg_net's response table is not reachable over the API.
function psql(sql: string): string {
  return execFileSync(
    'docker',
    [
      'exec',
      '-i',
      'supabase_db_the-accords',
      'psql',
      '-U',
      'postgres',
      '-At',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input: sql, encoding: 'utf8' },
  ).trim();
}

describe('the database calling the scheduled functions with the key from Vault', () => {
  // poke_resolver is what pg_cron runs every minute. It reads the secret key from Vault and sends
  // it on `apikey` through pg_net. Other tests sweep every Phase themselves, so resolving a Phase
  // would prove nothing here. Instead this asks about a Phase id that only this test knows: the
  // function's answer to that id (200, "no such Phase") can only come from the database's own
  // call, and only if the function accepted the key it sent.
  it('is accepted by resolve-phases when the database sends it from Vault', async () => {
    const marker = randomUUID();
    const { error } = await admin().rpc('poke_resolver', { p_phase: marker });
    expect(error).toBeNull();
    await waitFor(
      'the database call to be answered by resolve-phases',
      async () =>
        psql(
          `select status_code from net._http_response where content like '%${marker}%' and status_code = 200;`,
        ) === '200' || false,
      30_000,
    );
  }, 40_000);
});
