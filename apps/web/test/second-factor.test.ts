import { describe, expect, it } from 'vitest';
import { gameService } from '../src/game-service';
import { freshTotpCode } from '../e2e/support/totp';
import { localSupabase } from '../e2e/support/local-supabase';
import {
  clientWithSession,
  emailLinkPlayer,
  inviteCode,
  newPlayer,
  sessionToken,
} from './legacy-supabase';

const refused = /second factor/i;

// Enrols and verifies an authenticator app for a signed-in client; returns the secret.
async function enrol(client: ReturnType<typeof clientWithSession>) {
  const enrolled = await client.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'phone' });
  if (enrolled.error) throw enrolled.error;
  const { id, totp } = enrolled.data;
  const verified = await client.auth.mfa.challengeAndVerify({
    factorId: id,
    code: await freshTotpCode(totp.secret),
  });
  if (verified.error) throw verified.error;
  return { factorId: id, secret: totp.secret };
}

describe('second factor for email-link sign-ins', () => {
  it('refuses every game service call from an email-link session without a verified factor', async () => {
    const ada = await emailLinkPlayer('Ada');
    const client = await ada.signIn();
    const service = gameService(client);

    await expect(service.createGame('Nope', {})).rejects.toThrow(refused);
    await expect(service.listGames()).rejects.toThrow(refused);
    await expect(service.joinGame('whatever')).rejects.toThrow(refused);
    await expect(client.from('profiles').select('id')).resolves.toMatchObject({
      error: { message: expect.stringMatching(refused) },
    });
  });

  it('refuses the save-orders Edge Function too', async () => {
    const ada = await emailLinkPlayer('Ada');
    const client = await ada.signIn();
    const token = (await client.auth.getSession()).data.session?.access_token as string;
    const { url, publishableKey } = localSupabase();
    const res = await fetch(`${url}/functions/v1/save-orders`, {
      method: 'POST',
      headers: {
        apikey: publishableKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ phase_id: crypto.randomUUID(), orders: [] }),
    });
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: string }).error).toMatch(refused);
  });

  it('lets the same Player in once they enrol an authenticator app and enter a code', async () => {
    const ada = await emailLinkPlayer('Ada');
    const first = await ada.signIn();
    const { factorId, secret } = await enrol(first);

    // This session now holds the second factor.
    const service = gameService(first);
    const gameId = await service.createGame('Mine', {});
    expect(await service.listGames()).toHaveLength(1);

    // A new email-link session is refused until it enters a code.
    const second = await ada.signIn();
    await expect(gameService(second).listGames()).rejects.toThrow(refused);
    const challenge = await second.auth.mfa.challengeAndVerify({
      factorId,
      code: await freshTotpCode(secret),
    });
    expect(challenge.error).toBeNull();
    expect((await gameService(second).listGames()).map((g) => g.id)).toEqual([gameId]);
    // The server refuses a TOTP code it already accepted, so the second code waits for the next
    // 30 s step: up to 30 s on its own, more than the default timeout (this failed in CI).
  }, 90_000);

  it('keeps Game data out of reach of a member whose session has no second factor', async () => {
    const host = await emailLinkPlayer('Host');
    const hostClient = await host.signIn();
    await enrol(hostClient);
    const gameId = await gameService(hostClient).createGame('Secret', {});
    const code = await inviteCode(
      { service: gameService(hostClient) } as Parameters<typeof inviteCode>[0],
      gameId,
    );
    expect(code).toBeTruthy();

    // The Host's later session, before the code is entered, sees nothing (this is what Realtime
    // and every table read go through).
    const later = await host.signIn();
    const read = await later.from('game_members').select('game_id');
    expect(read.error?.message).toMatch(refused);
  });

  it('lets a Google sign-in play without a second factor', async () => {
    const player = await newPlayer('Gina');
    const google = clientWithSession(sessionToken(player.id, ['oauth']));
    const service = gameService(google);
    await service.createGame('Google game', {});
    expect(await service.listGames()).toHaveLength(1);
  });

  it('refuses an email-link session token (otp) and a bare aal1 token, and accepts aal2', async () => {
    const player = await newPlayer('Otto');
    const otp = clientWithSession(sessionToken(player.id, ['otp']));
    await expect(gameService(otp).listGames()).rejects.toThrow(refused);
    const aal2 = clientWithSession(sessionToken(player.id, ['otp', 'totp'], 'aal2'));
    expect(await gameService(aal2).listGames()).toEqual([]);
  });

  it('lets a Player remove their factor and enrol another', async () => {
    const ada = await emailLinkPlayer('Ada');
    const client = await ada.signIn();
    const { factorId } = await enrol(client);
    const removed = await client.auth.mfa.unenroll({ factorId });
    expect(removed.error).toBeNull();
    await client.auth.refreshSession();
    await expect(gameService(client).listGames()).rejects.toThrow(refused);

    const again = await enrol(client);
    await client.auth.refreshSession();
    expect(await gameService(client).listGames()).toEqual([]);
    expect(again.factorId).not.toBe(factorId);
  });
});
