import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freshTotpCode } from '../e2e/support/totp';
import { apiClient, password } from './support';

// The extras an Operator switches on by env: JOIN_CODE and Google sign-in. A second app server
// runs with them (in a one-off container next to `docker compose up`), with a stand-in for
// Google's token endpoint.

const run = promisify(execFile);
const root = new URL('../../..', import.meta.url).pathname;
const extras = 'http://localhost:8081';
const joinCode = 'open-sesame';
let container = '';

beforeAll(async () => {
  const env = {
    JOIN_CODE: joinCode,
    GOOGLE_CLIENT_ID: 'test-client',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_TOKEN_URL: 'http://localhost:9999/token',
  };
  const { stdout } = await run(
    'docker',
    [
      ...['compose', 'run', '-d', '--rm', '--no-deps', '-p', '8081:8080'],
      ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
      ...['app', 'sh', '-c'],
      'node apps/server/test/google-stub.ts & exec node apps/server/src/main.ts',
    ],
    { cwd: root },
  );
  container = stdout.trim();
  for (let i = 0; i < 120; i++) {
    if (
      await fetch(`${extras}/api/config`).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('The second app server did not start');
}, 90_000);

afterAll(async () => {
  if (container) await run('docker', ['rm', '-f', container]);
});

function uniqueName(label: string): string {
  return `${label}_${randomBytes(4).toString('hex')}`;
}

async function signUp(base: string, body: Record<string, unknown>) {
  const res = await fetch(`${base}/api/sign-up`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: base },
    body: JSON.stringify({ password, ...body }),
  });
  return { status: res.status, data: await res.json() };
}

// Signs in with Google through the stand-in: start, then come back to the callback with a code,
// which the stand-in turns into the Google account `sub`. Returns where the app sent the browser
// and the cookies it set.
async function googleSignIn(sub: string, start = '') {
  const started = await fetch(`${extras}/api/google/start${start}`, { redirect: 'manual' });
  const location = new URL(started.headers.get('location') ?? '');
  const startCookie = started.headers.getSetCookie()[0]!.split(';')[0]!;
  const state = location.searchParams.get('state') ?? '';
  const back = await fetch(
    `${extras}/api/google/callback?code=${encodeURIComponent(sub)}&state=${state}`,
    { redirect: 'manual', headers: { cookie: startCookie } },
  );
  const cookies = back.headers.getSetCookie().map((c) => c.split(';')[0]!);
  return {
    started: location,
    status: back.status,
    location: back.headers.get('location'),
    session: cookies.find((c) => c.startsWith('accords_session=')),
    google: cookies.find((c) => /^accords_google=./.test(c)),
  };
}

describe('JOIN_CODE', () => {
  it('is not asked for when unset', async () => {
    expect(await apiClient()('GET', 'config')).toEqual({ joinCode: false, google: false });
    expect((await signUp('http://localhost:8080', { username: uniqueName('free') })).status).toBe(
      200,
    );
  });

  it('when set, is needed to sign up', async () => {
    expect(await apiClient(undefined, extras)('GET', 'config')).toEqual({
      joinCode: true,
      google: true,
    });
    expect((await signUp(extras, { username: uniqueName('none') })).data.error).toBe(
      'Enter the join code from the Operator',
    );
    expect(
      (await signUp(extras, { username: uniqueName('wrong'), joinCode: 'nope' })).data.error,
    ).toBe('Wrong join code');
    expect((await signUp(extras, { username: uniqueName('right'), joinCode })).status).toBe(200);
  });
});

describe('Google sign-in', () => {
  it('is off when unconfigured', async () => {
    const res = await fetch('http://localhost:8080/api/google/start', { redirect: 'manual' });
    expect(res.status).toBe(401);
  });

  it('sends the Player to Google with state and PKCE', async () => {
    const { started } = await googleSignIn(uniqueName('g'), `?joinCode=${joinCode}`);
    expect(started.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(started.searchParams)).toMatchObject({
      client_id: 'test-client',
      redirect_uri: `${extras}/api/google/callback`,
      response_type: 'code',
      code_challenge_method: 'S256',
    });
  });

  it('makes an account the first time (with the join code) and signs into it after', async () => {
    const sub = uniqueName('ada');
    const refused = await googleSignIn(sub);
    expect(refused).toMatchObject({ status: 302, location: '/?google=join-code' });
    expect(refused.session).toBeUndefined();

    const first = await googleSignIn(sub, `?joinCode=${joinCode}`);
    expect(first).toMatchObject({ status: 302, location: '/' });
    const me = await apiClient(first.session, extras)<{ id: string; username: string }>(
      'GET',
      'session',
    );
    expect(me.username).toBe(sub);

    // The same Google account again: the same account, no join code needed.
    const again = await googleSignIn(sub);
    expect(again.location).toBe('/');
    expect(await apiClient(again.session, extras)('GET', 'session')).toMatchObject({ id: me.id });
  });

  it('gives a taken username a suffix', async () => {
    const name = uniqueName('bob');
    await signUp(extras, { username: name, joinCode });
    const { session } = await googleSignIn(name, `?joinCode=${joinCode}`);
    const { username } = await apiClient(session, extras)<{ username: string }>('GET', 'session');
    expect(username).toMatch(new RegExp(`^${name}_[0-9a-f]{4}$`));
  });

  it('refuses a wrong state and an ID token meant for another app', async () => {
    const res = await fetch(`${extras}/api/google/callback?code=x&state=forged`, {
      redirect: 'manual',
    });
    expect(res.headers.get('location')).toBe('/?google=failed');
    const other = await googleSignIn(uniqueName('other-app'), `?joinCode=${joinCode}`);
    expect(other).toMatchObject({ location: '/?google=failed', session: undefined });
  });

  it('asks a Player with two-factor on for their code', async () => {
    const sub = uniqueName('cy');
    const first = await googleSignIn(sub, `?joinCode=${joinCode}`);
    const cy = apiClient(first.session, extras);
    const { secret } = await cy<{ secret: string }>('POST', 'two-factor/new');
    await cy('PUT', 'two-factor', { secret, code: await freshTotpCode(secret) });

    const second = await googleSignIn(sub);
    expect(second).toMatchObject({ location: '/?google=code', session: undefined });
    const half = apiClient(second.google, extras);
    await expect(half('GET', 'session')).rejects.toThrow('Not signed in');
    await expect(half('POST', 'google/code', { code: '000000' })).rejects.toThrow('Wrong code');
    const res = await fetch(`${extras}/api/google/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: extras, cookie: second.google! },
      body: JSON.stringify({ code: await freshTotpCode(secret) }),
    });
    expect(await res.json()).toMatchObject({ username: sub, twoFactor: true });
    const session = res.headers.getSetCookie()[0]!.split(';')[0];
    expect(await apiClient(session, extras)('GET', 'session')).toMatchObject({ username: sub });
  }, 60_000);
});
