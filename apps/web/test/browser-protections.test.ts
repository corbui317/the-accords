import { describe, expect, it } from 'vitest';
import { newPlayer, password } from './support';

const baseUrl = process.env.ACCORDS_URL ?? 'http://localhost:8080';

function post(path: string, body: unknown, headers: Record<string, string>) {
  return fetch(`${baseUrl}/api/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

const wrong = { username: 'nobody_here', password: 'wrong-password' };

describe('the origin check', () => {
  it('refuses a request from another site, or with no origin at all', async () => {
    for (const headers of [
      { origin: 'https://evil.example' },
      { origin: 'null' },
      { origin: `${baseUrl}.evil.example` },
      { referer: 'https://evil.example/page' },
      {},
    ]) {
      const res = await post('sign-in', wrong, headers);
      expect(res.status, JSON.stringify(headers)).toBe(403);
    }
  });

  it('lets a request from this site through, by Origin or by Referer', async () => {
    expect((await post('sign-in', wrong, { origin: baseUrl })).status).toBe(400);
    expect((await post('sign-in', wrong, { referer: `${baseUrl}/settings` })).status).toBe(400);
  });

  it('refuses a signed-in Player’s cookie sent from another site', async () => {
    const ada = await newPlayer('Ada');
    const res = await fetch(`${baseUrl}/api/rpc/create_game`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://evil.example',
        cookie: (await signInCookie(ada.username))!,
      },
      body: '{}',
    });
    expect(res.status).toBe(403);
  });

  it('does not ask for it on a GET', async () => {
    expect((await fetch(`${baseUrl}/api/config`)).status).toBe(200);
  });
});

describe('response headers', () => {
  it('are on the API, the app and a missing file', async () => {
    for (const path of ['/api/config', '/', '/no/such/screen']) {
      const res = await fetch(`${baseUrl}${path}`);
      const csp = res.headers.get('content-security-policy') ?? '';
      expect(csp, path).toContain("default-src 'self'");
      expect(csp, path).toContain("script-src 'self'");
      expect(csp, path).toContain("frame-ancestors 'none'");
      expect(res.headers.get('x-content-type-options'), path).toBe('nosniff');
      expect(res.headers.get('x-frame-options'), path).toBe('DENY');
      expect(res.headers.get('referrer-policy'), path).toBe('same-origin');
      expect(res.headers.get('strict-transport-security'), path).toBeNull();
    }
  });

  it('are on a refusal too', async () => {
    const res = await post('sign-in', wrong, {});
    expect(res.status).toBe(403);
    expect(res.headers.get('x-frame-options')).toBe('DENY');
  });
});

async function signInRaw(username: string, headers: Record<string, string> = {}) {
  return post('sign-in', { username, password }, { origin: baseUrl, ...headers });
}

async function signInCookie(username: string) {
  const res = await signInRaw(username);
  return res.headers.getSetCookie()[0]?.split(';')[0];
}

function session(cookie: string, headers: Record<string, string> = {}) {
  return fetch(`${baseUrl}/api/session`, { headers: { cookie, ...headers } });
}

describe('the session cookie', () => {
  it('is accords_session over HTTP', async () => {
    const ada = await newPlayer('Ada');
    const res = await signInRaw(ada.username);
    const cookies = res.headers.getSetCookie();
    expect(cookies).toHaveLength(1);
    expect(cookies[0]).toMatch(/^accords_session=.+; Path=\/; HttpOnly; SameSite=Lax/);
    expect(cookies[0]).not.toContain('Secure');
  });

  it('is __Host-accords_session on HTTPS, and clears the old name', async () => {
    const ada = await newPlayer('Ada');
    const res = await signInRaw(ada.username, { 'x-forwarded-proto': 'https' });
    const [host, old] = res.headers.getSetCookie();
    expect(host).toMatch(/^__Host-accords_session=.+; Path=\/; HttpOnly; SameSite=Lax/);
    expect(host).toContain('; Secure');
    expect(host).not.toMatch(/Domain=/i);
    expect(old).toMatch(/^accords_session=; .*Max-Age=0/);
    const cookie = host!.split(';')[0]!;
    expect((await session(cookie, { 'x-forwarded-proto': 'https' })).status).toBe(200);
  });

  it('keeps a Player signed in with the old name after the upgrade', async () => {
    const ada = await newPlayer('Ada');
    const old = (await signInCookie(ada.username))!;
    expect(old).toMatch(/^accords_session=/);
    const res = await session(old, { 'x-forwarded-proto': 'https' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ username: ada.username });
  });

  it('prefers the __Host- cookie when both names arrive', async () => {
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    const good = (await signInCookie(ada.username))!.replace(
      'accords_session',
      '__Host-accords_session',
    );
    const planted = (await signInCookie(bob.username))!;
    const res = await session(`${planted}; ${good}`);
    expect(await res.json()).toMatchObject({ username: ada.username });
  });

  it('refuses a session when one name arrives twice with different values', async () => {
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    const a = (await signInCookie(ada.username))!;
    const b = (await signInCookie(bob.username))!;
    expect((await session(`${a}; ${b}`)).status).toBe(401);
    expect((await session(`${a}; ${a}`)).status).toBe(200);
    const host = (c: string) => c.replace('accords_session', '__Host-accords_session');
    expect((await session(`${host(a)}; ${host(b)}`)).status).toBe(401);
  });

  it('ignores old-name cookies another site planted when the __Host- one is there', async () => {
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    const a = (await signInCookie(ada.username))!;
    const b = (await signInCookie(bob.username))!;
    const good = a.replace('accords_session', '__Host-accords_session');
    const res = await session(`${a}; ${b}; ${good}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ username: ada.username });
  });

  it('is cleared under both names at sign-out on HTTPS', async () => {
    const ada = await newPlayer('Ada');
    const res = await post(
      'sign-out',
      {},
      {
        origin: baseUrl,
        cookie: (await signInCookie(ada.username))!,
        'x-forwarded-proto': 'https',
      },
    );
    const cleared = res.headers.getSetCookie().map((c) => c.split('=')[0]);
    expect(cleared).toEqual(['__Host-accords_session', 'accords_session']);
  });
});
