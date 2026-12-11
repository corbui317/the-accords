import { describe, expect, it } from 'vitest';
import { totpCode } from '../e2e/support/totp';
import { newPlayer, password, signIn } from './support';
import type { TestPlayer } from './support';

const step = 30_000;

// Adds an authenticator app with a code from the current step and returns its secret.
async function addApp(player: TestPlayer): Promise<string> {
  const { secret } = await player.call<{ secret: string }>('POST', 'two-factor/new');
  await player.call('PUT', 'two-factor', { secret, code: totpCode(secret) });
  return secret;
}

describe('two-factor', () => {
  it('never asks a Player without it for a code', async () => {
    const ada = await newPlayer('Ada');
    const answer = await signIn({ username: ada.username, password });
    expect(answer.status).toBe(200);
    expect(answer.data).toMatchObject({ username: ada.username, twoFactor: false });
    expect(answer.cookie).toBeTruthy();
  });

  it('asks for a code after the password, and gives no session until it passes', async () => {
    const ada = await newPlayer('Ada');
    const secret = await addApp(ada);
    expect(await ada.call('GET', 'session')).toMatchObject({ twoFactor: true });

    const asked = await signIn({ username: ada.username, password });
    expect(asked.data).toEqual({ codeNeeded: true });
    expect(asked.cookie).toBeUndefined();

    // A wrong password is still refused first.
    const wrongPassword = await signIn({
      username: ada.username,
      password: 'nope-nope',
      code: '1',
    });
    expect(wrongPassword.data.error).toBe('Wrong username or password');

    const wrongCode = await signIn({ username: ada.username, password, code: '000000' });
    expect(wrongCode.data.error).toBe('Wrong code');
    expect(wrongCode.cookie).toBeUndefined();

    // The code for the next step (one step of clock drift is allowed); the code used to add the
    // app is spent already.
    const next = totpCode(secret, Date.now() + step);
    const signedIn = await signIn({ username: ada.username, password, code: next });
    expect(signedIn.data).toMatchObject({ username: ada.username, twoFactor: true });
    expect(signedIn.cookie).toBeTruthy();

    const reused = await signIn({ username: ada.username, password, code: next });
    expect(reused.data.error).toBe('Wrong code');
    expect(reused.cookie).toBeUndefined();
  });

  it('refuses to turn on with a wrong code', async () => {
    const ada = await newPlayer('Ada');
    const { secret } = await ada.call<{ secret: string; uri: string }>('POST', 'two-factor/new');
    await expect(ada.call('PUT', 'two-factor', { secret, code: '000000' })).rejects.toThrow(
      'Wrong code',
    );
    expect(await ada.call('GET', 'session')).toMatchObject({ twoFactor: false });
  });

  it('stops asking once the Player removes the app, which takes a current code', async () => {
    const ada = await newPlayer('Ada');
    const secret = await addApp(ada);
    await expect(ada.call('DELETE', 'two-factor', {})).rejects.toThrow('Wrong code');
    await expect(ada.call('DELETE', 'two-factor', { code: '000000' })).rejects.toThrow(
      'Wrong code',
    );
    expect(await ada.call('GET', 'session')).toMatchObject({ twoFactor: true });
    await ada.call('DELETE', 'two-factor', { code: totpCode(secret) });
    const answer = await signIn({ username: ada.username, password });
    expect(answer.data).toMatchObject({ twoFactor: false });
    expect(answer.cookie).toBeTruthy();
  });

  it('refuses codes for a while after five wrong ones', async () => {
    const ada = await newPlayer('Ada');
    const secret = await addApp(ada);
    for (let i = 0; i < 5; i++) await signIn({ username: ada.username, password, code: '000000' });
    const right = totpCode(secret, Date.now() + step);
    const answer = await signIn({ username: ada.username, password, code: right });
    expect(answer.data.error).toMatch(/too many wrong codes/i);
  });
});
