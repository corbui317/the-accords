import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AccountError,
  addTwoFactor,
  choosePassword,
  clearedSessionCookieHeader,
  removeTwoFactor,
  resetPassword,
  sessionAccount,
  sessionCookie,
  sessionCookieHeader,
  sessionToken,
  signIn,
  signUp,
} from './accounts.ts';
import pg from 'pg';
import { startBackground } from './background.ts';
import { asPlayer, migrate, pool, serverSecret } from './db.ts';
import { GameError, callFunction, read, saveOrders } from './game.ts';
import { vapidKeys } from './notify.ts';
import { newTotpSecret, totpUri } from './totp.ts';

const port = Number(process.env.PORT ?? 8080);
const webDir = fileURLToPath(new URL('../../web/dist/', import.meta.url));
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

await migrate();
const secret = await serverSecret('session');
const { publicKey: pushKey } = await vapidKeys();
startBackground();

type Me = {
  id: string;
  username: string;
  displayName: string;
  twoFactor: boolean;
  operator: boolean;
  mustChangePassword: boolean;
};

// A Player's account. Given a session's version, only if no password reset has ended the session.
async function me(accountId: string, sessionVersion?: number): Promise<Me | null> {
  const { rows } = await pool.query<Me>(
    `select a.id, a.username, p.display_name as "displayName",
       a.totp_secret is not null as "twoFactor", a.is_operator as "operator",
       a.must_change_password as "mustChangePassword"
     from public.accounts a join public.profiles p on p.id = a.id
     where a.id = $1 and ($2::integer is null or a.session_version = $2)`,
    [accountId, sessionVersion ?? null],
  );
  return rows[0] ?? null;
}

function cookie(req: IncomingMessage, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new AccountError('Send JSON');
  }
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 10_000) throw new AccountError('Too large');
  }
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new AccountError('Send JSON');
  }
}

function json(res: ServerResponse, status: number, data: unknown, headers = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
}

async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const route = `${req.method} ${path}`;
  const secure = req.headers['x-forwarded-proto'] === 'https';

  if (route === 'POST /api/sign-up' || route === 'POST /api/sign-in') {
    const { username, password, code } = await body(req);
    const account =
      route === 'POST /api/sign-up'
        ? await signUp(username, password)
        : await signIn(username, password, code);
    if (account === 'code needed') return json(res, 200, { codeNeeded: true });
    const token = sessionToken(secret, account);
    return json(res, 200, await me(account.id), {
      'set-cookie': sessionCookieHeader(token, secure),
    });
  }
  if (route === 'POST /api/sign-out') {
    return json(res, 200, {}, { 'set-cookie': clearedSessionCookieHeader() });
  }
  // The public half of the Web Push key pair, which the browser subscribes with.
  if (route === 'GET /api/push-key') return json(res, 200, { publicKey: pushKey });

  const session = sessionAccount(secret, cookie(req, sessionCookie));
  const player = session && (await me(session.id, session.version));
  if (!player) return json(res, 401, { error: 'Not signed in' });

  if (route === 'GET /api/session') return json(res, 200, player);
  // After a password reset, choosing a new password comes before anything else.
  if (route === 'POST /api/password') {
    await choosePassword(player.id, (await body(req)).password);
    return json(res, 200, { ...player, mustChangePassword: false });
  }
  if (player.mustChangePassword) return json(res, 403, { error: 'Choose a new password first' });

  if (path.startsWith('/api/operator/')) {
    if (!player.operator) return json(res, 403, { error: 'Only the Operator can do that' });
    if (route === 'GET /api/operator/players') {
      const { rows } = await pool.query(
        `select a.username, p.display_name as "displayName"
         from public.accounts a join public.profiles p on p.id = a.id order by a.username`,
      );
      return json(res, 200, rows);
    }
    if (route === 'POST /api/operator/reset-password') {
      return json(res, 200, { password: await resetPassword((await body(req)).username) });
    }
  }
  if (route === 'PUT /api/profile') {
    const displayName = String((await body(req)).displayName ?? '').trim();
    if (!displayName || displayName.length > 40) {
      throw new AccountError('A display name is 1 to 40 characters');
    }
    await asPlayer(player.id, (db) =>
      db.query('update public.profiles set display_name = $1 where id = auth.uid()', [displayName]),
    );
    return json(res, 200, { ...player, displayName });
  }
  // Two-factor: a new secret to show (nothing is stored until a code from it is confirmed).
  if (route === 'POST /api/two-factor/new') {
    const secret = newTotpSecret();
    return json(res, 200, { secret, uri: totpUri(secret, player.username) });
  }
  if (route === 'PUT /api/two-factor') {
    const { secret, code } = await body(req);
    await addTwoFactor(player.id, secret, code);
    return json(res, 200, { ...player, twoFactor: true });
  }
  if (route === 'DELETE /api/two-factor') {
    await removeTwoFactor(player.id);
    return json(res, 200, { ...player, twoFactor: false });
  }

  const [, kind, name] = path.split('/').slice(1);
  if (req.method === 'POST' && kind === 'rpc' && name) {
    return json(res, 200, await callFunction(player.id, name, await body(req)));
  }
  if (req.method === 'GET' && kind === 'read' && name) {
    const param = new URL(req.url ?? '', 'http://x').searchParams.get('id') ?? undefined;
    return json(res, 200, await read(player.id, name, param));
  }
  if (route === 'POST /api/orders')
    return json(res, 200, await saveOrders(player.id, await body(req)));
  json(res, 404, { error: 'Not found' });
}

// The built web app; any other path is a screen of the single-page app.
async function web(res: ServerResponse, path: string): Promise<void> {
  // path starts with '/', so normalize never climbs above webDir.
  const file = normalize(decodeURIComponent(path));
  try {
    const data = await readFile(webDir + file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(await readFile(webDir + 'index.html'));
  }
}

createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  try {
    if (path.startsWith('/api/')) await api(req, res, path);
    else await web(res, path);
  } catch (e) {
    if (e instanceof AccountError) return json(res, 400, { error: e.message });
    if (e instanceof GameError) return json(res, e.status, { error: e.message });
    // The game functions' own refusals ("Only the Host can …") and row-level security.
    if (e instanceof pg.DatabaseError) return json(res, 400, { error: e.message });
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong' });
  }
}).listen(port, () => console.log(`The Accords is running on port ${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => pool.end().finally(() => process.exit(0)));
}
