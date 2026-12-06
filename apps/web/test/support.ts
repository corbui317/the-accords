import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import type { Api } from '../src/api';
import { gameService } from '../src/game-service';

// The database tests run against the app server as Operators run it: `docker compose up` at the
// repo root (ACCORDS_URL to use another address). Players go through the same API as the browser.

const baseUrl = process.env.ACCORDS_URL ?? 'http://localhost:8080';
const root = new URL('../../..', import.meta.url).pathname;
const run = promisify(execFile);

export type TestPlayer = {
  id: string;
  username: string;
  // The raw API as this Player, for calls the game service does not offer.
  call: Api;
  service: ReturnType<typeof gameService>;
};

const password = 'test-password-1234';

// The API with a given session cookie, or none (a signed-out visitor).
export function apiClient(cookie?: string): Api {
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${baseUrl}/api/${path}`, {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? `The server answered ${res.status}`);
    return data as T;
  };
}

export function anonymousClient(): Api {
  return apiClient();
}

// A new account, signed up through the API, with its display name set.
export async function newPlayer(displayName: string): Promise<TestPlayer> {
  const username = `${displayName.toLowerCase().slice(0, 8)}_${randomBytes(5).toString('hex')}`;
  const res = await fetch(`${baseUrl}/api/sign-up`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!res.ok) throw new Error(`Sign-up failed: ${await res.text()}`);
  const cookie = (res.headers.get('set-cookie') ?? '').split(';')[0];
  const call = apiClient(cookie);
  const me = await call<{ id: string }>('PUT', 'profile', { displayName });
  return { id: me.id, username, call, service: gameService(call) };
}

export async function inviteCode(host: TestPlayer, gameId: string): Promise<string> {
  const game = await host.service.getGame(gameId);
  if (!game) throw new Error('Host cannot see their Game');
  return game.invite_code;
}

// Runs SQL as the database owner (what Supabase's secret key used to do) and returns the rows of
// a query. Test values are uuids and literals we made, so interpolating them is fine.
export async function adminSql<T = Record<string, unknown>>(query: string): Promise<T[]> {
  const select = /^\s*(select|with)\b/i.test(query);
  const { stdout } = await run(
    'docker',
    [
      ...['compose', 'exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', 'accords'],
      ...['-v', 'ON_ERROR_STOP=1', '-qAt', '-c'],
      select ? `select coalesce(json_agg(t), '[]') from (${query}) t` : query,
    ],
    { cwd: root },
  );
  return select ? (JSON.parse(stdout) as T[]) : [];
}

// Simulates the Deadline passing.
export async function passDeadline(phaseId: string) {
  await adminSql(
    `update public.phases set deadline = now() - interval '1 second' where id = '${phaseId}'`,
  );
}

// Resolves what is ready now, as the server's Phase timer will (ticket #45).
export async function resolveNow(phaseId?: string) {
  const { stdout } = await run(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'app',
      'node',
      'apps/server/src/resolve-now.ts',
      ...(phaseId ? [phaseId] : []),
    ],
    { cwd: root },
  );
  return JSON.parse(stdout) as { phase_id: string; resolved: boolean; reason?: string }[];
}

export async function waitFor<T>(
  what: string,
  check: () => Promise<T | false>,
  ms = 15_000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
