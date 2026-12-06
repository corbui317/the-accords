import { describe, expect, it } from 'vitest';
import { totpCode } from '../e2e/support/totp';
import {
  accords,
  adminSql,
  anonymousClient,
  apiClient,
  newPlayer,
  password,
  signIn,
} from './support';
import type { TestPlayer } from './support';

// These tests hand the Operator role around, so they run one after another (the default in a file).

async function temporaryPassword(username: string): Promise<string> {
  const printed = await accords('reset-password', username);
  const found = /Temporary password for \S+: (\S+)/.exec(printed);
  if (!found?.[1]) throw new Error(`No temporary password in: ${printed}`);
  return found[1];
}

// Checks what a reset did: old sessions and password are gone, two-factor is off, and the Player
// must choose a new password (not the temporary one) before anything else works.
async function expectReset(player: TestPlayer, temporary: string) {
  await expect(player.call('GET', 'session')).rejects.toThrow('Not signed in');
  expect((await signIn({ username: player.username, password })).data.error).toBe(
    'Wrong username or password',
  );

  const signedIn = await signIn({ username: player.username, password: temporary });
  expect(signedIn.data).toMatchObject({ mustChangePassword: true, twoFactor: false });
  const call = apiClient(signedIn.cookie);
  await expect(call('GET', 'read/games')).rejects.toThrow('Choose a new password first');
  await expect(call('PUT', 'profile', { displayName: 'X' })).rejects.toThrow(
    'Choose a new password first',
  );
  await expect(call('POST', 'password', { password: temporary })).rejects.toThrow(
    'other than the temporary one',
  );
  expect(await call('POST', 'password', { password: 'brand-new-password' })).toMatchObject({
    mustChangePassword: false,
  });
  expect(await call('GET', 'session')).toMatchObject({ mustChangePassword: false });
  await expect(call('POST', 'password', { password: 'another-password' })).rejects.toThrow(
    'does not need changing',
  );
  expect(
    (await signIn({ username: player.username, password: 'brand-new-password' })).data,
  ).toMatchObject({ username: player.username, mustChangePassword: false });
}

describe('the Operator', () => {
  it('is exactly one account', async () => {
    await newPlayer('Ada');
    expect(await adminSql('select id from public.accounts where is_operator')).toHaveLength(1);
  });

  it('is handed over with `accords make-operator`, which takes the role from the last one', async () => {
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    expect(await accords('make-operator', ada.username)).toContain('is now the Operator');
    expect(await ada.call('GET', 'session')).toMatchObject({ operator: true });
    expect(await bob.call('GET', 'session')).toMatchObject({ operator: false });

    await accords('make-operator', bob.username);
    expect(await ada.call('GET', 'session')).toMatchObject({ operator: false });
    expect(await bob.call('GET', 'session')).toMatchObject({ operator: true });
    expect(await adminSql('select id from public.accounts where is_operator')).toHaveLength(1);

    await expect(accords('make-operator', 'nobody_here')).rejects.toThrow(
      'No Player has that username',
    );
  });

  it('alone can list Players and reset passwords through the API', async () => {
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    await accords('make-operator', ada.username);

    const players = await ada.call<{ username: string; displayName: string }[]>(
      'GET',
      'operator/players',
    );
    expect(players).toContainEqual({ username: bob.username, displayName: 'Bob' });

    await expect(bob.call('GET', 'operator/players')).rejects.toThrow('Only the Operator');
    await expect(
      bob.call('POST', 'operator/reset-password', { username: ada.username }),
    ).rejects.toThrow('Only the Operator');
    await expect(anonymousClient()('GET', 'operator/players')).rejects.toThrow('Not signed in');
  });

  it('resets a password from the Operator page API', async () => {
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    await accords('make-operator', ada.username);
    const { password: temporary } = await ada.call<{ password: string }>(
      'POST',
      'operator/reset-password',
      { username: bob.username },
    );
    await expectReset(bob, temporary);
  });
});

describe('`accords reset-password`', () => {
  it('prints a temporary password, clears two-factor and ends the Player’s sessions', async () => {
    const bob = await newPlayer('Bob');
    const { secret } = await bob.call<{ secret: string }>('POST', 'two-factor/new');
    await bob.call('PUT', 'two-factor', { secret, code: totpCode(secret) });

    await expectReset(bob, await temporaryPassword(bob.username));
  });

  it('refuses an unknown username', async () => {
    await expect(accords('reset-password', 'nobody_here')).rejects.toThrow(
      'No Player has that username',
    );
  });
});
