import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freshTotpCode } from '../e2e/support/totp';
import { adminSql, apiClient, password } from './support';

// The extras an Operator switches on: invite-only sign-up and Google sign-in. A second app server
// runs with Google on (in a one-off container next to `docker compose up`), with a stand-in for
// Google's token endpoint. It has a database of its own, so switching invite-only on there cannot
// stop the other tests signing up on the main server.

const run = promisify(execFile);
const root = new URL('../../..', import.meta.url).pathname;
const extras = 'http://localhost:8081';
const database = 'accords_extras';
let container = '';

const sql = <T = Record<string, unknown>>(query: string) => adminSql<T>(query, database);

beforeAll(async () => {
  await adminSql(`drop database if exists ${database} with (force)`);
  await adminSql(`create database ${database}`);
  const env = {
    DATABASE_URL: `postgres://postgres:accords@db:5432/${database}`,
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
  await serverUp();
  // This server counts accounts only, like the main one (see manualResolver in support.ts); the
  // last test turns the address throttle on.
  await sql(`insert into public.service_config (key, value) values ('throttle', 'off')`);
}, 90_000);

async function serverUp() {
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
}

// The setup codes the server has printed so far, in order.
async function printedCodes(): Promise<string[]> {
  const { stdout, stderr } = await run('docker', ['logs', container]);
  return [...`${stdout}${stderr}`.matchAll(/Setup code for the first account: (\S+)/g)].map(
    (m) => m[1]!,
  );
}

afterAll(async () => {
  if (container) await run('docker', ['rm', '-f', container]);
  await adminSql(`drop database if exists ${database} with (force)`);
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
  const cookie = res.headers.getSetCookie()[0]?.split(';')[0];
  return { status: res.status, data: await res.json(), cookie };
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

let operator: ReturnType<typeof apiClient>;

// A new invite code, made by the Operator.
async function freshInvite() {
  return operator<{ code: string; expiresAt: string }>('POST', 'operator/invites');
}

describe('setup code', () => {
  let code = '';
  const guest = () => apiClient(undefined, extras);

  it('is printed at start, and again, the same, on each restart until used', async () => {
    const [first] = await printedCodes();
    expect(first).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    code = first!;
    await run('docker', ['restart', container]);
    await serverUp();
    expect(await printedCodes()).toEqual([code, code]);
    expect(await guest()('GET', 'config')).toMatchObject({ setupCode: true });
  }, 60_000);

  it('is kept only as a hash', async () => {
    const rows = await sql<{ value: string }>(
      `select value from public.service_config where key = 'setup_code_hash'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.value).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is needed for the first sign-up, by password', async () => {
    const none = await signUp(extras, { username: uniqueName('early') });
    expect(none.status).toBe(400);
    expect(none.data.error).toMatch(/setup code/);
    const wrong = await signUp(extras, { username: uniqueName('early'), setup: 'ABCD-EFGH-JKLM' });
    expect(wrong).toMatchObject({ status: 400, data: { error: 'That setup code does not work' } });
    expect(await sql(`select 1 from public.accounts`)).toHaveLength(0);
  });

  it('is needed for the first sign-up, by Google', async () => {
    expect(await googleSignIn(uniqueName('early'))).toMatchObject({
      location: '/?google=setup',
      session: undefined,
    });
    expect(await googleSignIn(uniqueName('early'), '?setup=ABCD-EFGH-JKLM')).toMatchObject({
      location: '/?google=setup',
      session: undefined,
    });
    expect(await sql(`select 1 from public.accounts`)).toHaveLength(0);
  });

  it('makes the first Google account the Operator and is then used up', async () => {
    const typed = code.toLowerCase().replaceAll('-', ' ');
    const first = await googleSignIn(uniqueName('first'), `?setup=${encodeURIComponent(typed)}`);
    expect(first).toMatchObject({ status: 302, location: '/' });
    expect(await apiClient(first.session, extras)('GET', 'session')).toMatchObject({
      operator: true,
    });
    expect(await guest()('GET', 'config')).toMatchObject({ setupCode: false });
    expect(await sql(`select 1 from public.service_config where key = 'setup_code_hash'`)).toEqual(
      [],
    );
    // Sign-up is open again (invite-only is off), without the code.
    expect((await signUp(extras, { username: uniqueName('free') })).status).toBe(200);
    await sql(`truncate public.accounts cascade`);
  });

  it('makes the first password account the Operator', async () => {
    // A server with no accounts again gets a new code at its next start.
    await run('docker', ['restart', container]);
    await serverUp();
    const fresh = (await printedCodes()).at(-1)!;
    expect(fresh).not.toBe(code);
    const first = await signUp(extras, { username: uniqueName('olly'), setup: fresh });
    expect(first.data).toMatchObject({ operator: true });
    operator = apiClient(first.cookie, extras);
    expect((await signUp(extras, { username: uniqueName('late'), setup: fresh })).status).toBe(200);
  }, 60_000);
});

describe('invite codes', () => {
  it('leave sign-up open until the Operator switches invite-only on', async () => {
    expect(await apiClient(undefined, extras)('GET', 'config')).toEqual({
      inviteOnly: false,
      setupCode: false,
      google: true,
      passkeys: false,
    });
    expect((await signUp(extras, { username: uniqueName('free') })).status).toBe(200);
  });

  it('are managed by the Operator only', async () => {
    const pat = apiClient((await signUp(extras, { username: uniqueName('pat') })).cookie, extras);
    for (const [method, path] of [
      ['GET', 'operator/invites'],
      ['POST', 'operator/invites'],
      ['PUT', 'operator/invite-only'],
    ] as const) {
      await expect(pat(method, path, method === 'GET' ? undefined : {})).rejects.toThrow(
        'Only the Operator can do that',
      );
    }
  });

  it('are asked for once invite-only is on', async () => {
    await operator('PUT', 'operator/invite-only', { inviteOnly: true });
    expect(await apiClient(undefined, extras)('GET', 'config')).toEqual({
      inviteOnly: true,
      setupCode: false,
      google: true,
      passkeys: false,
    });
    expect((await signUp(extras, { username: uniqueName('none') })).data.error).toBe(
      'Enter an invite code from the Operator',
    );
    const wrong = await signUp(extras, { username: uniqueName('wrong'), invite: 'ABCD-EFGH-JKLM' });
    expect(wrong.status).toBe(400);
    expect(wrong.data.error).toMatch(/does not work/);
  });

  it('work once, however the code is typed, and are then gone from the list', async () => {
    const { code } = await freshInvite();
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    const listed = () => operator<{ invites: unknown[] }>('GET', 'operator/invites');
    const before = (await listed()).invites.length;
    const typed = code.toLowerCase().replaceAll('-', ' ');
    expect((await signUp(extras, { username: uniqueName('one'), invite: typed })).status).toBe(200);
    expect((await listed()).invites.length).toBe(before - 1);
    const again = await signUp(extras, { username: uniqueName('two'), invite: code });
    expect(again.data.error).toMatch(/does not work/);
  });

  it('are kept only as a hash', async () => {
    const { code } = await freshInvite();
    const rows = await sql<{ code_hash: string }>(`select code_hash from public.invites`);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.code_hash))).toBe(true);
    expect(JSON.stringify(rows)).not.toContain(code.replaceAll('-', ''));
  });

  it('are used up only when the account is made', async () => {
    const { code } = await freshInvite();
    const taken = uniqueName('taken');
    await signUp(extras, { username: taken, invite: (await freshInvite()).code });
    expect((await signUp(extras, { username: taken, invite: code })).data.error).toBe(
      'That username is taken',
    );
    expect((await signUp(extras, { username: 'x', invite: code })).status).toBe(400);
    expect((await signUp(extras, { username: uniqueName('then'), invite: code })).status).toBe(200);
  });

  it('expire after 7 days', async () => {
    const { code, expiresAt } = await freshInvite();
    const days = (new Date(expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThan(7.01);
    await sql(`update public.invites set expires_at = now() - interval '1 second'`);
    expect(
      (await signUp(extras, { username: uniqueName('late'), invite: code })).data.error,
    ).toMatch(/does not work/);
    const { invites } = await operator<{ invites: unknown[] }>('GET', 'operator/invites');
    expect(invites).toEqual([]);
  });

  it('can be revoked while unused', async () => {
    const { code } = await freshInvite();
    const { invites } = await operator<{ invites: { id: string; createdBy: string }[] }>(
      'GET',
      'operator/invites',
    );
    expect(invites).toHaveLength(1);
    await operator('POST', 'operator/invites/revoke', { id: invites[0]!.id });
    expect(
      (await signUp(extras, { username: uniqueName('revoked'), invite: code })).data.error,
    ).toMatch(/does not work/);
    expect((await operator<{ invites: unknown[] }>('GET', 'operator/invites')).invites).toEqual([]);
    await expect(
      operator('POST', 'operator/invites/revoke', { id: invites[0]!.id }),
    ).rejects.toThrow('No such invite');
  });
});

describe('Google sign-in', () => {
  it('is off when unconfigured', async () => {
    const res = await fetch('http://localhost:8080/api/google/start', { redirect: 'manual' });
    expect(res.status).toBe(401);
  });

  it('sends the Player to Google with state and PKCE', async () => {
    const { started } = await googleSignIn(
      uniqueName('g'),
      `?invite=${(await freshInvite()).code}`,
    );
    expect(started.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(started.searchParams)).toMatchObject({
      client_id: 'test-client',
      redirect_uri: `${extras}/api/google/callback`,
      response_type: 'code',
      code_challenge_method: 'S256',
    });
  });

  it('makes an account the first time (with an invite code) and signs into it after', async () => {
    const sub = uniqueName('ada');
    const refused = await googleSignIn(sub);
    expect(refused).toMatchObject({ status: 302, location: '/?google=invite' });
    expect(refused.session).toBeUndefined();

    const first = await googleSignIn(sub, `?invite=${(await freshInvite()).code}`);
    expect(first).toMatchObject({ status: 302, location: '/' });
    const me = await apiClient(first.session, extras)<{ id: string; username: string }>(
      'GET',
      'session',
    );
    expect(me.username).toBe(sub);

    // The same Google account again: the same account, no invite code needed.
    const again = await googleSignIn(sub);
    expect(again.location).toBe('/');
    expect(await apiClient(again.session, extras)('GET', 'session')).toMatchObject({ id: me.id });
  });

  it('gives a taken username a suffix', async () => {
    const name = uniqueName('bob');
    await signUp(extras, { username: name, invite: (await freshInvite()).code });
    const { session } = await googleSignIn(name, `?invite=${(await freshInvite()).code}`);
    const { username } = await apiClient(session, extras)<{ username: string }>('GET', 'session');
    expect(username).toMatch(new RegExp(`^${name}_[0-9a-f]{4}$`));
  });

  it('refuses a wrong state and an ID token meant for another app', async () => {
    const res = await fetch(`${extras}/api/google/callback?code=x&state=forged`, {
      redirect: 'manual',
    });
    expect(res.headers.get('location')).toBe('/?google=failed');
    const other = await googleSignIn(
      uniqueName('other-app'),
      `?invite=${(await freshInvite()).code}`,
    );
    expect(other).toMatchObject({ location: '/?google=failed', session: undefined });
  });

  it('asks a Player with two-factor on for their code', async () => {
    const sub = uniqueName('cy');
    const first = await googleSignIn(sub, `?invite=${(await freshInvite()).code}`);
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

describe('invite codes and Google', () => {
  it('are used up by the Google account they make, and not needed with invite-only off', async () => {
    const { code } = await freshInvite();
    const first = await googleSignIn(uniqueName('gina'), `?invite=${code}`);
    expect(first).toMatchObject({ status: 302, location: '/' });
    const reused = await googleSignIn(uniqueName('gus'), `?invite=${code}`);
    expect(reused).toMatchObject({ location: '/?google=invite', session: undefined });

    await operator('PUT', 'operator/invite-only', { inviteOnly: false });
    const open = await googleSignIn(uniqueName('gwen'));
    expect(open).toMatchObject({ status: 302, location: '/' });
    expect(open.session).toBeDefined();
    await operator('PUT', 'operator/invite-only', { inviteOnly: true });
  });
});

describe('password checks', () => {
  // On this server, so the burst cannot make the tests on the main server wait.
  it('answer 503 with a retry hint when too many are waiting', async () => {
    // Two checks run at once and 32 wait; send bursts until the queue overflows.
    let busy: Response | undefined;
    for (let wave = 0; wave < 5 && !busy; wave++) {
      const answers = await Promise.all(
        Array.from({ length: 200 }, (_, i) =>
          fetch(`${extras}/api/sign-in`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: extras },
            body: JSON.stringify({
              username: `nobody_busy_${wave}_${i}`,
              password: 'wrong-password',
            }),
          }),
        ),
      );
      expect(answers.every((a) => a.status === 400 || a.status === 503)).toBe(true);
      busy = answers.find((a) => a.status === 503);
    }
    expect(busy?.headers.get('retry-after')).toMatch(/^\d+$/);
    expect(await busy?.json()).toMatchObject({ retryAfter: expect.any(Number) });
  });
});

describe('wrong invite codes', () => {
  it('count against the address, which is then paused', async () => {
    // Count addresses now (the server reads the setting at most once a second).
    await sql(`delete from public.service_config where key = 'throttle'`);
    await new Promise((resolve) => setTimeout(resolve, 1200));
    const statuses: number[] = [];
    for (let i = 0; i < 30; i++) {
      const wrong = await signUp(extras, { username: uniqueName('guess'), invite: `WRNG-${i}` });
      statuses.push(wrong.status);
      if (wrong.status === 429) break;
    }
    // Twenty failures are free, the 21st starts the pause (earlier wrong codes count too).
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.length).toBeLessThanOrEqual(22);
    expect(statuses.slice(0, -1).every((status) => status === 400)).toBe(true);
    // A valid code is refused too while the address waits.
    const { code } = await freshInvite();
    const paused = await signUp(extras, { username: uniqueName('paused'), invite: code });
    expect(paused.status).toBe(429);
    expect(paused.data.retryAfter).toBeGreaterThan(0);
  });
});
