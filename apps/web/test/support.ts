import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError } from '../src/api';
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

export const password = 'test-password-1234';

// The API with a given session cookie, or none (a signed-out visitor).
export function apiClient(cookie?: string, base = baseUrl): Api {
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const res = await fetch(`${base}/api/${path}`, {
      method,
      headers: {
        // What a browser sends from a page of this server: non-GET requests need it.
        origin: base,
        ...(cookie ? { cookie } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new ApiError(data.error ?? `The server answered ${res.status}`, data.problems);
    }
    return data as T;
  };
}

// Signs in through the API: what it answered and the session cookie it set, if any.
export async function signIn(body: { username: string; password: string; code?: string }) {
  const res = await fetch(`${baseUrl}/api/sign-in`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify(body),
  });
  const cookie = res.headers.get('set-cookie')?.split(';')[0];
  return { status: res.status, data: await res.json(), cookie };
}

export function anonymousClient(): Api {
  return apiClient();
}

// A new account, signed up through the API, with its display name set.
export async function newPlayer(displayName: string): Promise<TestPlayer> {
  const username = `${displayName.toLowerCase().slice(0, 8)}_${randomBytes(5).toString('hex')}`;
  const res = await fetch(`${baseUrl}/api/sign-up`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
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

// Runs SQL as the database owner and returns the rows of a query. Test values are uuids and
// literals we made, so interpolating them is fine.
export async function adminSql<T = Record<string, unknown>>(
  query: string,
  database = 'accords',
): Promise<T[]> {
  const select = /^\s*(select|with)\b/i.test(query);
  const { stdout } = await run(
    'docker',
    [
      ...['compose', 'exec', '-T', 'db', 'psql', '-U', 'postgres', '-d', database],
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

// Runs one of the server's scripts in the app container and returns what it printed (JSON).
async function inApp<T>(script: string, ...args: string[]): Promise<T> {
  const { stdout } = await run(
    'docker',
    ['compose', 'exec', '-T', 'app', 'node', `apps/server/src/${script}`, ...args],
    { cwd: root },
  );
  return JSON.parse(stdout) as T;
}

// Runs the Operator's `accords` command in the app container and returns what it printed.
export async function accords(...args: string[]): Promise<string> {
  const { stdout } = await run('docker', ['compose', 'exec', '-T', 'app', 'accords', ...args], {
    cwd: root,
  });
  return stdout;
}

// Resolves what is ready now, as the server's minute timer does.
export async function resolveNow(phaseId?: string) {
  return inApp<{ phase_id: string; resolved: boolean; reason?: string }[]>(
    'resolve-now.ts',
    ...(phaseId ? [phaseId] : []),
  );
}

// Sends the notifications that are due now, as the server's minute timer does.
export async function notifyNow() {
  return inApp<{ sent: number }>('notify-now.ts');
}

// Stops the server's minute timer resolving Phases (a Seat submitting still resolves at once), so a
// test that passes a Deadline decides when the Phase resolves. Also stops the sign-in throttle
// counting addresses (the tests sign up many Players from one), while it still counts accounts, and
// stops the first sign-up needing the setup code.
// Never set by an Operator.
export async function manualResolver() {
  await adminSql(
    `insert into public.service_config (key, value) values ('resolver', 'manual'), ('throttle', 'off'), ('setup_code', 'off')
     on conflict (key) do update set value = excluded.value`,
  );
}

// Turns the minute timer and the address throttle back on.
export async function timedResolver() {
  await adminSql(
    `delete from public.service_config where key in ('resolver', 'throttle', 'setup_code')`,
  );
}

// Makes the server record pushes in push_deliveries instead of sending them (the test endpoints
// are made up). Never set by an Operator.
export async function fakePushSender() {
  await adminSql(
    `insert into public.service_config (key, value) values ('push_sender', 'fake')
     on conflict (key) do update set value = 'fake'`,
  );
}

export type Delivery = {
  kind: string;
  endpoint: string;
  status: string;
  payload: { title: string; body: string; url: string };
};

// Everything the push sender has been asked to send to a Player so far.
export async function deliveriesTo(userId: string): Promise<Delivery[]> {
  return adminSql<Delivery>(
    `select kind, endpoint, status, payload from public.push_deliveries
     where user_id = '${userId}' order by created_at`,
  );
}

let pushCounter = 0;
// Turns notifications on for a Player's "device" with a made-up subscription.
export async function subscribe(player: TestPlayer) {
  const sub = {
    endpoint: `https://push.example.test/send/${player.id}-${Date.now()}-${pushCounter++}`,
    p256dh:
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  await player.service.savePushSubscription(sub);
  return sub;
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
