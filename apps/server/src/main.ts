import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AccountError,
  addTwoFactor,
  checkPasswordOf,
  choosePassword,
  clearedSessionCookieHeaders,
  endSessions,
  googleAccount,
  InviteError,
  SetupError,
  removeTwoFactor,
  resetPassword,
  sessionAccount,
  hostSessionCookie,
  sessionCookie,
  sessionCookieHeaders,
  sessionToken,
  seal,
  signIn,
  signInWithCode,
  signUp,
  unseal,
} from './accounts.ts';
import pg from 'pg';
import { addressKey, clientAddress } from './address.ts';
import { startBackground, stopBackground } from './background.ts';
import { asPlayer, migrate, OldDatabaseError, pool, serverSecret } from './db.ts';
import { GameError, callFunction, read, saveOrders } from './game.ts';
import { googleClaims, googleOn, googleStart } from './google.ts';
import { inviteOnly, makeInvite, revokeInvite, setInviteOnly, unusedInvites } from './invites.ts';
import { announceSetupCode, setupCodeNeeded } from './setup-code.ts';
import { vapidKeys } from './notify.ts';
import {
  addPasskey,
  listPasskeys,
  proofOptions,
  proveWithPasskey,
  registrationOptions,
  relyingParty,
  removePasskey,
  signInOptions,
  signInWithPasskey,
} from './passkeys.ts';
import { cookieValues, sameOrigin, setSecurityHeaders } from './security.ts';
import {
  addressFailures,
  BusyError,
  passwordBudget,
  ThrottledError,
  waitText,
} from './throttle.ts';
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

try {
  await migrate();
} catch (e) {
  if (!(e instanceof OldDatabaseError)) throw e;
  // The Operator's way out, without a stack trace.
  console.error(e.message);
  await pool.end();
  process.exit(1);
}
await announceSetupCode();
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
  hasPassword: boolean;
};

// A Player's account. Given a session's version, only if no password reset has ended the session.
async function me(accountId: string, sessionVersion?: number): Promise<Me | null> {
  const { rows } = await pool.query<Me>(
    `select a.id, a.username, p.display_name as "displayName",
       a.totp_secret is not null as "twoFactor", a.is_operator as "operator",
       a.must_change_password as "mustChangePassword", a.password_hash is not null as "hasPassword"
     from public.accounts a join public.profiles p on p.id = a.id
     where a.id = $1 and ($2::integer is null or a.session_version = $2)`,
    [accountId, sessionVersion ?? null],
  );
  return rows[0] ?? null;
}

function cookie(req: IncomingMessage, name: string): string | undefined {
  return cookieValues(req, name)[0];
}

// The session token the request carries: the __Host- one if there is one, else the old name's. The
// name used, sent twice with different values (someone planted a second cookie), is refused. Only
// that name is checked: another site on the parent domain can plant old-name cookies, and they must
// not end a session the __Host- cookie holds.
function sessionTokenOf(req: IncomingMessage): string | undefined {
  for (const name of [hostSessionCookie, sessionCookie]) {
    const values = cookieValues(req, name);
    if (values.length === 0) continue;
    return new Set(values).size === 1 ? values[0] : undefined;
  }
  return undefined;
}

async function body(req: IncomingMessage, limit = 10_000): Promise<Record<string, unknown>> {
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new AccountError('Send JSON');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) throw new AccountError('Too large');
    chunks.push(chunk);
  }
  let data: unknown;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new AccountError('Send JSON');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new AccountError('Send a JSON object');
  }
  return data as Record<string, unknown>;
}

// The throttle counts addresses, unless the tests have turned that off (service_config.throttle =
// 'off', set by the tests and never by an Operator): they sign up many Players from one address.
// Accounts are always counted. Read at most once a second.
let addressesCounted = { at: 0, on: true };
async function countAddresses(): Promise<boolean> {
  if (Date.now() - addressesCounted.at > 1000) {
    const off = await pool.query(
      `select 1 from public.service_config where key = 'throttle' and value = 'off'`,
    );
    addressesCounted = { at: Date.now(), on: !off.rowCount };
  }
  return addressesCounted.on;
}

// The routes that take a password: each spends the address's budget of 60 a minute.
const passwordRoutes = new Set([
  'POST /api/sign-in',
  'POST /api/sign-up',
  'POST /api/password',
  'POST /api/operator/reset-password',
  'POST /api/passkeys/register-options',
  'POST /api/passkeys/remove',
]);

// A passkey sign-in for a Player with two-factor on keeps who is half signed in in a short-lived
// signed cookie, until the code comes.
const passkeyCookie = 'accords_passkey';
const passkeyBody = 50_000;
function passkeyCookieHeader(value: string): string {
  return `${passkeyCookie}=${value}; Path=/api/passkeys; HttpOnly; SameSite=Lax; Max-Age=600; Secure`;
}
const clearedPasskeyCookie = `${passkeyCookie}=; Path=/api/passkeys; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;

function json(res: ServerResponse, status: number, data: unknown, headers = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
}

function redirect(res: ServerResponse, location: string, cookies: string[]): void {
  res.writeHead(302, { location, 'set-cookie': cookies });
  res.end();
}

// Google sign-in keeps its state (and, for a Player with two-factor on, who is half signed in) in
// a short-lived signed cookie.
type GoogleState = {
  state?: string;
  verifier?: string;
  invite?: string;
  setup?: string;
  pending?: string;
};
const googleCookie = 'accords_google';
function googleCookieHeader(value: string, secure: boolean): string {
  return `${googleCookie}=${value}; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=600${secure ? '; Secure' : ''}`;
}
const clearedGoogleCookie = `${googleCookie}=; Path=/api/google; HttpOnly; SameSite=Lax; Max-Age=0`;

// What the Operator registers in Google Cloud: https://<domain>/api/google/callback.
function googleRedirectUri(req: IncomingMessage, secure: boolean): string {
  return `${secure ? 'https' : 'http'}://${req.headers.host}/api/google/callback`;
}

async function googleCallback(req: IncomingMessage, res: ServerResponse, secure: boolean) {
  const params = new URL(req.url ?? '', 'http://x').searchParams;
  const saved = unseal<GoogleState>(secret, cookie(req, googleCookie));
  const code = params.get('code');
  try {
    if (!saved?.state || !saved.verifier || params.get('state') !== saved.state || !code) {
      throw new AccountError('Google sign-in failed');
    }
    // An address paused for wrong invite codes may not try another one this way either.
    if ((saved.invite || saved.setup) && (await countAddresses())) {
      if (addressFailures.retryAfter(addressKey(clientAddress(req)))) {
        throw new InviteError('Too many wrong invite codes. Try again later');
      }
    }
    const claims = await googleClaims(code, saved.verifier, googleRedirectUri(req, secure));
    const account = await googleAccount(claims.sub, claims.email, saved.invite, saved.setup);
    if (account.codeNeeded) {
      const pending = seal(secret, { pending: account.id }, 600);
      return redirect(res, '/?google=code', [googleCookieHeader(pending, secure)]);
    }
    const token = sessionToken(secret, account);
    redirect(res, '/', [...sessionCookieHeaders(token, secure), clearedGoogleCookie]);
  } catch (e) {
    if (!(e instanceof AccountError)) throw e;
    if (e instanceof InviteError && e.guess && (await countAddresses())) {
      addressFailures.fail(addressKey(clientAddress(req)));
    }
    const reason =
      e instanceof SetupError ? 'setup' : e instanceof InviteError ? 'invite' : 'failed';
    redirect(res, `/?google=${reason}`, [clearedGoogleCookie]);
  }
}

// The proof a Player gives before a passkey is added or removed: their password, or an assertion
// from one of their passkeys made for this action.
async function proveChange(
  rp: NonNullable<ReturnType<typeof relyingParty>>,
  accountId: string,
  action: 'add' | 'remove',
  given: Record<string, unknown>,
  address: string | null,
): Promise<void> {
  if (given.assertion !== undefined) {
    return proveWithPasskey(rp, accountId, action, given.assertion);
  }
  if (given.password === undefined)
    throw new AccountError('Confirm with your password or a passkey');
  await checkPasswordOf(accountId, given.password, address);
}

async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
  const route = `${req.method} ${path}`;
  const secure = req.headers['x-forwarded-proto'] === 'https';

  // Only pages of this server may change anything.
  if (req.method !== 'GET' && req.method !== 'HEAD' && !sameOrigin(req)) {
    return json(res, 403, { error: 'This request did not come from this site' });
  }

  // The address as the throttle counts it, or null when the tests turned that off.
  const address = (await countAddresses()) ? addressKey(clientAddress(req)) : null;
  if (address !== null && passwordRoutes.has(route)) {
    const wait = passwordBudget.take(address);
    if (wait) throw new ThrottledError(wait);
  }

  // What the sign-in screen offers: an invite code field, a Google button.
  if (route === 'GET /api/config') {
    return json(res, 200, {
      inviteOnly: await inviteOnly(),
      // True until the first account is made: sign-up then needs the code in the server log.
      setupCode: await setupCodeNeeded(),
      google: googleOn,
      // Passkeys are offered only over HTTPS, on a domain name.
      passkeys: relyingParty(req) !== null,
    });
  }
  if (route === 'POST /api/sign-up' || route === 'POST /api/sign-in') {
    const { username, password, code, invite, setup } = await body(req);
    const wait = address === null ? 0 : addressFailures.retryAfter(address);
    if (wait) throw new ThrottledError(wait);
    let account;
    try {
      account =
        route === 'POST /api/sign-up'
          ? await signUp(username, password, invite, setup)
          : await signIn(username, password, code, address);
    } catch (e) {
      // A wrong invite code counts against the address (a wrong password is counted in signIn).
      if (e instanceof InviteError && e.guess && address !== null) addressFailures.fail(address);
      throw e;
    }
    if (account === 'code needed') return json(res, 200, { codeNeeded: true });
    const token = sessionToken(secret, account);
    return json(res, 200, await me(account.id), {
      'set-cookie': sessionCookieHeaders(token, secure),
    });
  }
  if (googleOn && route === 'GET /api/google/start') {
    const query = new URL(req.url ?? '', 'http://x').searchParams;
    const invite = query.get('invite') ?? '';
    const setup = query.get('setup') ?? '';
    const { url, state, verifier } = googleStart(googleRedirectUri(req, secure));
    const saved = seal(secret, { state, verifier, invite, setup }, 600);
    return redirect(res, url, [googleCookieHeader(saved, secure)]);
  }
  if (googleOn && route === 'GET /api/google/callback') return googleCallback(req, res, secure);
  if (googleOn && route === 'POST /api/google/code') {
    const pending = unseal<GoogleState>(secret, cookie(req, googleCookie))?.pending;
    if (!pending) throw new AccountError('Start again: sign in with Google');
    const account = await signInWithCode(pending, (await body(req)).code);
    return json(res, 200, await me(account.id), {
      'set-cookie': [
        ...sessionCookieHeaders(sessionToken(secret, account), secure),
        clearedGoogleCookie,
      ],
    });
  }
  // Sign in with a passkey (HTTPS only). Not throttled: an assertion cannot be guessed.
  if (path.startsWith('/api/passkeys/') && !path.startsWith('/api/passkeys/register')) {
    const rp = relyingParty(req);
    if (!rp) return json(res, 404, { error: 'Passkeys need an HTTPS address' });
    if (route === 'POST /api/passkeys/sign-in-options') {
      return json(res, 200, await signInOptions(rp, address));
    }
    if (route === 'POST /api/passkeys/sign-in') {
      const account = await signInWithPasskey(rp, (await body(req, passkeyBody)).response);
      if (account.codeNeeded) {
        // Two-factor still applies: remember who passed, for the code (like Google sign-in).
        const pending = seal(secret, { pending: account.id }, 600);
        return json(res, 200, { codeNeeded: true }, { 'set-cookie': passkeyCookieHeader(pending) });
      }
      return json(res, 200, await me(account.id), {
        'set-cookie': [
          ...sessionCookieHeaders(sessionToken(secret, account), secure),
          clearedPasskeyCookie,
        ],
      });
    }
    if (route === 'POST /api/passkeys/code') {
      const pending = unseal<{ pending?: string }>(secret, cookie(req, passkeyCookie))?.pending;
      if (!pending) throw new AccountError('Start again: sign in with a passkey');
      const account = await signInWithCode(pending, (await body(req)).code);
      return json(res, 200, await me(account.id), {
        'set-cookie': [
          ...sessionCookieHeaders(sessionToken(secret, account), secure),
          clearedPasskeyCookie,
        ],
      });
    }
  }
  // Ends the session on the server too, by bumping the account's session version (which signs the
  // Player out on every device).
  if (route === 'POST /api/sign-out') {
    const session = sessionAccount(secret, sessionTokenOf(req));
    if (session) await endSessions(session.id, session.version);
    return json(res, 200, {}, { 'set-cookie': clearedSessionCookieHeaders(secure) });
  }
  // The public half of the Web Push key pair, which the browser subscribes with.
  if (route === 'GET /api/push-key') return json(res, 200, { publicKey: pushKey });

  const session = sessionAccount(secret, sessionTokenOf(req));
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
    if (route === 'GET /api/operator/invites') {
      return json(res, 200, { inviteOnly: await inviteOnly(), invites: await unusedInvites() });
    }
    if (route === 'PUT /api/operator/invite-only') {
      const { inviteOnly: on } = await body(req);
      if (typeof on !== 'boolean') throw new AccountError('Send inviteOnly as true or false');
      await setInviteOnly(on);
      return json(res, 200, { inviteOnly: on });
    }
    // The code is in this answer and nowhere else: only its hash is kept.
    if (route === 'POST /api/operator/invites') {
      return json(res, 200, await makeInvite(player.id));
    }
    if (route === 'POST /api/operator/invites/revoke') {
      await revokeInvite((await body(req)).id);
      return json(res, 200, {});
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
      db.query('update public.profiles set display_name = $1 where id = public.current_player()', [
        displayName,
      ]),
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
    await removeTwoFactor(player.id, (await body(req)).code);
    return json(res, 200, { ...player, twoFactor: false });
  }

  // Passkeys: adding or removing one needs the current password, or a passkey assertion made for
  // that request (POST /api/passkeys/proof-options first), so a session alone cannot add its own.
  if (path.startsWith('/api/passkeys')) {
    const rp = relyingParty(req);
    if (!rp) return json(res, 404, { error: 'Passkeys need an HTTPS address' });
    if (route === 'GET /api/passkeys') return json(res, 200, await listPasskeys(player.id));
    if (route === 'POST /api/passkeys/proof-options') {
      return json(res, 200, await proofOptions(rp, player.id, (await body(req)).action));
    }
    if (route === 'POST /api/passkeys/register-options') {
      await proveChange(rp, player.id, 'add', await body(req, passkeyBody), address);
      return json(res, 200, await registrationOptions(rp, player));
    }
    if (route === 'POST /api/passkeys/register') {
      return json(
        res,
        200,
        await addPasskey(rp, player.id, (await body(req, passkeyBody)).response),
      );
    }
    if (route === 'POST /api/passkeys/remove') {
      const given = await body(req, passkeyBody);
      await proveChange(rp, player.id, 'remove', given, address);
      return json(res, 200, await removePasskey(player.id, given.id));
    }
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
  try {
    // path starts with '/', so normalize never climbs above webDir. A malformed path (bad
    // percent-encoding) throws, and gets the app like any other unknown path.
    const file = normalize(decodeURIComponent(path));
    const data = await readFile(webDir + file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(await readFile(webDir + 'index.html'));
  }
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url ?? '/', 'http://x').pathname;
  setSecurityHeaders(res);
  try {
    if (path.startsWith('/api/')) await api(req, res, path);
    else await web(res, path);
  } catch (e) {
    if (e instanceof ThrottledError) {
      return json(
        res,
        429,
        {
          error: `Too many failed attempts. Try again in ${waitText(e.seconds)}`,
          retryAfter: e.seconds,
        },
        { 'retry-after': String(e.seconds) },
      );
    }
    if (e instanceof BusyError) {
      return json(res, 503, { error: e.message, retryAfter: 3 }, { 'retry-after': '3' });
    }
    if (e instanceof AccountError) return json(res, 400, { error: e.message });
    if (e instanceof GameError) return json(res, e.status, { ...e.extra, error: e.message });
    // The game functions' own refusals ("Only the Host can …") and row-level security.
    if (e instanceof pg.DatabaseError) return json(res, 400, { error: e.message });
    console.error(e);
    if (!res.headersSent) json(res, 500, { error: 'Something went wrong' });
  }
}).listen(port, () => console.log(`The Accords is running on port ${port}`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close();
    server.closeIdleConnections();
    stopBackground()
      .then(() => pool.end())
      .finally(() => process.exit(0));
  });
}
