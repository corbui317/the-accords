import { describe, expect, it } from 'vitest';
import { admin, inviteCode, newPlayer, passDeadline, waitFor } from './support';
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

describe('the database calling the scheduled functions with the key from Vault', () => {
  // poke_resolver (every minute, from pg_cron) is the only thing that can resolve this Phase:
  // nobody calls the function here. It reads the secret key from Vault (there is no key in
  // service_config any more) and sends it on `apikey`.
  it('resolves a Phase at its Deadline by itself', async () => {
    const ada = await newPlayer('Ada');
    const bo = await newPlayer('Bo');
    const gameId = await ada.service.createGame('Vault', {
      nation_assignment: 'pick',
      orders_minutes: 60,
      retreats_minutes: 30,
      adjustments_minutes: 45,
    });
    await bo.service.joinGame(await inviteCode(ada, gameId));
    await ada.service.claimNation(gameId, 'england');
    await bo.service.claimNation(gameId, 'france');
    const phaseId = await ada.service.startGame(gameId);
    await passDeadline(phaseId);
    await waitFor(
      'the scheduled job to resolve the Phase',
      async () => {
        const { data } = await admin().from('phases').select('resolved_at').eq('id', phaseId);
        return data?.[0]?.resolved_at ?? false;
      },
      90_000,
    );
  }, 100_000);
});
