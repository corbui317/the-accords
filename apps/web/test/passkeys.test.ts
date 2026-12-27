import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { freshTotpCode } from '../e2e/support/totp';
import { SoftwareAuthenticator } from './authenticator';
import { accords, adminSql, newPlayer, password, signIn } from './support';
import type { TestPlayer } from './support';

// Passkeys work only over HTTPS. The tests reach the server over HTTP and say they came in over
// HTTPS the way a proxy would (x-forwarded-proto), with the Origin a browser would send.

const baseUrl = process.env.ACCORDS_URL ?? 'http://localhost:8080';
const host = new URL(baseUrl).host;
const rpID = new URL(baseUrl).hostname;
const origin = `https://${host}`;

type Answer = { status: number; data: any; cookies: string[] }; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(
  method: string,
  path: string,
  body?: unknown,
  { cookie, https = true }: { cookie?: string; https?: boolean } = {},
): Promise<Answer> {
  const res = await fetch(`${baseUrl}/api/${path}`, {
    method,
    headers: {
      ...(https ? { 'x-forwarded-proto': 'https', origin } : { origin: baseUrl }),
      ...(cookie ? { cookie } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    status: res.status,
    data: await res.json().catch(() => ({})),
    cookies: res.headers.getSetCookie().map((c) => c.split(';')[0]!),
  };
}

// A signed-in Player's session cookie.
async function sessionOf(player: TestPlayer): Promise<string> {
  return (await signIn({ username: player.username, password })).cookie!;
}

// Adds a passkey with the password, the way Settings does.
async function addPasskey(cookie: string, device = new SoftwareAuthenticator(rpID, origin)) {
  const options = await call('POST', 'passkeys/register-options', { password }, { cookie });
  expect(options.status).toBe(200);
  const added = await call(
    'POST',
    'passkeys/register',
    { response: device.register(options.data) },
    { cookie },
  );
  expect(added.status, JSON.stringify(added.data)).toBe(200);
  return device;
}

// Signs in with a passkey: the answer, with the session cookie if one was made.
async function passkeySignIn(device: SoftwareAuthenticator, assertion = {}) {
  const options = await call('POST', 'passkeys/sign-in-options', {});
  expect(options.status).toBe(200);
  const answer = await call('POST', 'passkeys/sign-in', {
    response: device.assert(options.data, assertion),
  });
  return { ...answer, cookie: answer.cookies.find((c) => c.startsWith('__Host-accords_session=')) };
}

describe('passkeys over HTTP', () => {
  it('are not offered, and their routes do not exist', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    expect((await call('GET', 'config', undefined, { https: false })).data.passkeys).toBe(false);
    expect((await call('GET', 'config')).data.passkeys).toBe(true);
    for (const [method, path] of [
      ['POST', 'passkeys/sign-in-options'],
      ['GET', 'passkeys'],
      ['POST', 'passkeys/register-options'],
    ]) {
      const res = await call(method!, path!, method === 'GET' ? undefined : {}, {
        cookie,
        https: false,
      });
      expect(res.status, path).toBe(404);
    }
  });
});

describe('adding a passkey', () => {
  it('needs the password or a passkey, not just a session', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const bare = await call('POST', 'passkeys/register-options', {}, { cookie });
    expect(bare.status).toBe(400);
    expect(bare.data.error).toMatch(/password or a passkey/);
    const wrong = await call(
      'POST',
      'passkeys/register-options',
      { password: 'not-it-at-all' },
      { cookie },
    );
    expect(wrong.data.error).toBe('Wrong password');

    // Without options from the server, an authenticator's own response is no use.
    const device = new SoftwareAuthenticator(rpID, origin);
    const forged = await call(
      'POST',
      'passkeys/register',
      { response: device.register({ challenge: randomBytes(32).toString('base64url') }) },
      { cookie },
    );
    expect(forged.status).toBe(400);
    expect((await call('GET', 'passkeys', undefined, { cookie })).data).toEqual([]);
  });

  it('works with the password, lists the passkey and keeps its public key to itself', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    await addPasskey(cookie);
    const list = await call('GET', 'passkeys', undefined, { cookie });
    expect(list.data).toHaveLength(1);
    expect(Object.keys(list.data[0]).sort()).toEqual([
      'createdAt',
      'id',
      'lastUsedAt',
      'transports',
    ]);
    expect(list.data[0].transports).toEqual(['internal']);
  });

  it('counts wrong passwords against the account like a sign-in', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    for (let i = 0; i < 6; i++) {
      await call(
        'POST',
        'passkeys/register-options',
        { password: 'wrong-wrong-wrong' },
        { cookie },
      );
    }
    const paused = await call('POST', 'passkeys/register-options', { password }, { cookie });
    expect(paused.status).toBe(429);
  });

  it('refuses a registration without user verification, a replayed challenge and a second Player’s challenge', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const options = await call('POST', 'passkeys/register-options', { password }, { cookie });
    const device = new SoftwareAuthenticator(rpID, origin);
    const unverified = await call(
      'POST',
      'passkeys/register',
      { response: device.register(options.data, { userVerified: false }) },
      { cookie },
    );
    expect(unverified.status).toBe(400);
    // The challenge was spent by that try.
    const again = await call(
      'POST',
      'passkeys/register',
      { response: device.register(options.data) },
      { cookie },
    );
    expect(again.status).toBe(400);

    // Bo cannot finish a registration that was started for Ada.
    const bo = await newPlayer('Bo');
    const adas = await call('POST', 'passkeys/register-options', { password }, { cookie });
    const stolen = await call(
      'POST',
      'passkeys/register',
      { response: device.register(adas.data) },
      { cookie: await sessionOf(bo) },
    );
    expect(stolen.status).toBe(400);
  });

  it('refuses a registration made for another site', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const options = await call('POST', 'passkeys/register-options', { password }, { cookie });
    const elsewhere = new SoftwareAuthenticator('evil.example', 'https://evil.example');
    const res = await call(
      'POST',
      'passkeys/register',
      { response: elsewhere.register(options.data) },
      { cookie },
    );
    expect(res.status).toBe(400);
  });

  it('is limited to 20 passkeys', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    for (let i = 0; i < 20; i++) await addPasskey(cookie);
    expect((await call('GET', 'passkeys', undefined, { cookie })).data).toHaveLength(20);
    const options = await call('POST', 'passkeys/register-options', { password }, { cookie });
    expect(options.status).toBe(400);
    expect(options.data.error).toMatch(/at most 20 passkeys/);
  }, 60_000);
});

describe('signing in with a passkey', () => {
  it('gives a session, and bumps the counter and last-used time', async () => {
    const ada = await newPlayer('Ada');
    const device = await addPasskey(await sessionOf(ada));
    const signedIn = await passkeySignIn(device);
    expect(signedIn.status, JSON.stringify(signedIn.data)).toBe(200);
    expect(signedIn.data).toMatchObject({ username: ada.username, hasPassword: true });
    expect(signedIn.cookie).toBeDefined();
    const session = await call('GET', 'session', undefined, { cookie: signedIn.cookie! });
    expect(session.data.username).toBe(ada.username);
    const [row] = await adminSql<{ counter: number; last_used_at: string | null }>(
      `select counter, last_used_at from public.passkeys where account_id = '${ada.id}'`,
    );
    expect(row?.counter).toBe(1);
    expect(row?.last_used_at).not.toBeNull();
    expect((await passkeySignIn(device)).status).toBe(200);
  });

  it('refuses a replayed assertion and one for another site', async () => {
    const ada = await newPlayer('Ada');
    const device = await addPasskey(await sessionOf(ada));
    const options = await call('POST', 'passkeys/sign-in-options', {});
    const assertion = device.assert(options.data);
    expect((await call('POST', 'passkeys/sign-in', { response: assertion })).status).toBe(200);
    // The same bytes again: the challenge is spent (and the counter is not higher).
    expect((await call('POST', 'passkeys/sign-in', { response: assertion })).status).toBe(400);
    const other = await passkeySignIn(device, { origin: 'https://evil.example' });
    expect(other.status).toBe(400);
  });

  it('checks the counter: a passkey that goes backwards is refused', async () => {
    const ada = await newPlayer('Ada');
    const device = await addPasskey(await sessionOf(ada));
    expect((await passkeySignIn(device, { counter: 5 })).status).toBe(200);
    expect((await passkeySignIn(device, { counter: 5 })).status).toBe(400);
    expect((await passkeySignIn(device, { counter: 3 })).status).toBe(400);
    expect((await passkeySignIn(device, { counter: 6 })).status).toBe(200);
    const [row] = await adminSql<{ counter: number }>(
      `select counter from public.passkeys where account_id = '${ada.id}'`,
    );
    expect(row?.counter).toBe(6);
  });

  it('accepts an authenticator whose counter is always 0', async () => {
    const ada = await newPlayer('Ada');
    const device = await addPasskey(await sessionOf(ada));
    expect((await passkeySignIn(device, { counter: 0 })).status).toBe(200);
    expect((await passkeySignIn(device, { counter: 0 })).status).toBe(200);
  });

  it('refuses a passkey nobody added, and a challenge made for something else', async () => {
    const stranger = new SoftwareAuthenticator(rpID, origin);
    const options = await call('POST', 'passkeys/sign-in-options', {});
    const unknown = await call('POST', 'passkeys/sign-in', {
      response: stranger.assert(options.data),
    });
    expect(unknown.status).toBe(400);

    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const device = await addPasskey(cookie);
    const proof = await call('POST', 'passkeys/proof-options', { action: 'remove' }, { cookie });
    const wrongPurpose = await call('POST', 'passkeys/sign-in', {
      response: device.assert(proof.data),
    });
    expect(wrongPurpose.status).toBe(400);
  });

  it('works while the account is paused for wrong passwords: passkeys are not throttled', async () => {
    const ada = await newPlayer('Ada');
    const device = await addPasskey(await sessionOf(ada));
    for (let i = 0; i < 6; i++)
      await signIn({ username: ada.username, password: 'wrong-password-x' });
    expect((await signIn({ username: ada.username, password })).status).toBe(429);
    expect((await passkeySignIn(device)).status).toBe(200);
  });

  it('still asks for the two-factor code when it is on', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const device = await addPasskey(cookie);
    const { data } = await call('POST', 'two-factor/new', {}, { cookie });
    await call(
      'PUT',
      'two-factor',
      { secret: data.secret, code: await freshTotpCode(data.secret) },
      { cookie },
    );

    const first = await passkeySignIn(device);
    expect(first.data).toEqual({ codeNeeded: true });
    expect(first.cookie).toBeUndefined();
    const pending = first.cookies.find((c) => c.startsWith('accords_passkey='))!;
    expect((await call('GET', 'session', undefined, { cookie: pending })).status).toBe(401);
    const wrong = await call('POST', 'passkeys/code', { code: '000000' }, { cookie: pending });
    expect(wrong.data.error).toBe('Wrong code');
    // Without the half-signed-in cookie there is nothing to finish.
    expect((await call('POST', 'passkeys/code', { code: '123456' })).status).toBe(400);
    const second = await call(
      'POST',
      'passkeys/code',
      { code: await freshTotpCode(data.secret) },
      { cookie: pending },
    );
    expect(second.status, JSON.stringify(second.data)).toBe(200);
    expect(second.data.username).toBe(ada.username);
    expect(second.cookies.some((c) => c.startsWith('__Host-accords_session='))).toBe(true);
  }, 60_000);
});

describe('an Operator password reset', () => {
  it('removes the Player’s passkeys, so one added with a stolen password stops working', async () => {
    const ada = await newPlayer('Ada');
    const device = await addPasskey(await sessionOf(ada));
    await accords('reset-password', ada.username);
    expect((await passkeySignIn(device)).status).toBe(400);
    const rows = await adminSql(`select 1 from public.passkeys where account_id = '${ada.id}'`);
    expect(rows).toHaveLength(0);
  });
});

describe('removing a passkey', () => {
  it('needs the password or a fresh passkey assertion made for removing', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const first = await addPasskey(cookie);
    await addPasskey(cookie);
    const [one] = (await call('GET', 'passkeys', undefined, { cookie })).data;

    expect((await call('POST', 'passkeys/remove', { id: one.id }, { cookie })).status).toBe(400);
    const wrong = await call(
      'POST',
      'passkeys/remove',
      { id: one.id, password: 'nope-nope-nope' },
      { cookie },
    );
    expect(wrong.data.error).toBe('Wrong password');

    // An assertion made for adding does not do for removing.
    const forAdd = await call('POST', 'passkeys/proof-options', { action: 'add' }, { cookie });
    const misused = await call(
      'POST',
      'passkeys/remove',
      { id: one.id, assertion: first.assert(forAdd.data) },
      { cookie },
    );
    expect(misused.status).toBe(400);

    const forRemove = await call(
      'POST',
      'passkeys/proof-options',
      { action: 'remove' },
      { cookie },
    );
    expect(forRemove.data.allowCredentials).toHaveLength(2);
    const removed = await call(
      'POST',
      'passkeys/remove',
      { id: one.id, assertion: first.assert(forRemove.data) },
      { cookie },
    );
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(removed.data).toHaveLength(1);
    // The assertion is spent.
    expect(
      (await call('POST', 'passkeys/remove', { id: removed.data[0].id, password }, { cookie }))
        .status,
    ).toBe(200);
  });

  it('adds with a fresh passkey assertion instead of the password', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const first = await addPasskey(cookie);
    const proof = await call('POST', 'passkeys/proof-options', { action: 'add' }, { cookie });
    const options = await call(
      'POST',
      'passkeys/register-options',
      { assertion: first.assert(proof.data) },
      { cookie },
    );
    expect(options.status, JSON.stringify(options.data)).toBe(200);
    const second = new SoftwareAuthenticator(rpID, origin);
    const added = await call(
      'POST',
      'passkeys/register',
      { response: second.register(options.data) },
      { cookie },
    );
    expect(added.data).toHaveLength(2);
  });

  it('cannot take away another Player’s passkey', async () => {
    const ada = await newPlayer('Ada');
    const bo = await newPlayer('Bo');
    await addPasskey(await sessionOf(ada));
    const [adas] = (await call('GET', 'passkeys', undefined, { cookie: await sessionOf(ada) }))
      .data;
    const res = await call(
      'POST',
      'passkeys/remove',
      { id: adas.id, password },
      { cookie: await sessionOf(bo) },
    );
    expect(res.data.error).toBe('No such passkey');
  });

  it('never removes the last way in', async () => {
    const ada = await newPlayer('Ada');
    const cookie = await sessionOf(ada);
    const first = await addPasskey(cookie);
    await addPasskey(cookie);
    // Now the account has no password, as a Google account has none.
    await adminSql(`update public.accounts set password_hash = null where id = '${ada.id}'`);
    const signedIn = (await passkeySignIn(first)).cookie!;
    const list = (await call('GET', 'passkeys', undefined, { cookie: signedIn })).data;
    expect(list).toHaveLength(2);

    // With two passkeys, one can go (proved with the other kind of proof: a fresh assertion).
    const proof = (action: 'remove') =>
      call('POST', 'passkeys/proof-options', { action }, { cookie: signedIn });
    const removed = await call(
      'POST',
      'passkeys/remove',
      { id: list[1].id, assertion: first.assert((await proof('remove')).data) },
      { cookie: signedIn },
    );
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
    expect(removed.data).toHaveLength(1);

    // The last one stays: it is the only way in.
    const refused = await call(
      'POST',
      'passkeys/remove',
      { id: list[0].id, assertion: first.assert((await proof('remove')).data) },
      { cookie: signedIn },
    );
    expect(refused.status).toBe(400);
    expect(refused.data.error).toMatch(/only way to sign in/);
    expect((await call('GET', 'passkeys', undefined, { cookie: signedIn })).data).toHaveLength(1);
    // With no password there is none to prove with.
    const noPassword = await call(
      'POST',
      'passkeys/register-options',
      { password },
      { cookie: signedIn },
    );
    expect(noPassword.data.error).toMatch(/no password/);
  });
});
