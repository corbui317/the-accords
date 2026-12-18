import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { pool, transaction } from './db.ts';
import { accountFailures, addressFailures, passwordChecks, ThrottledError } from './throttle.ts';
import { AccountError, GuessError, InviteError } from './errors.ts';
import { checkSetupCode, setupCodeNeeded, useSetupCode } from './setup-code.ts';
import { checkInvite, inviteOnly, normalInvite, useInvite } from './invites.ts';
import { codeStep, isTotpSecret } from './totp.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export { AccountError, GuessError, InviteError, SetupError } from './errors.ts';

export type Account = { id: string; username: string; sessionVersion: number };

// Usernames are stored lower case, so "Ada" and "ada" are the same account.
function normalUsername(username: unknown): string {
  const name = String(username ?? '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(name)) {
    throw new AccountError('A username is 3 to 20 letters, digits or underscores');
  }
  return name;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await passwordChecks.run(() => scryptAsync(password, salt, 64));
  return `scrypt:${salt.toString('base64')}:${hash.toString('base64')}`;
}

export async function passwordMatches(password: string, stored: string | null): Promise<boolean> {
  const [, salt, hash] = (stored ?? '').split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await passwordChecks.run(() =>
    scryptAsync(password, Buffer.from(salt, 'base64'), expected.length),
  );
  return timingSafeEqual(actual, expected);
}

// A well-formed hash of a password nobody knows. A sign-in for a name with no account checks
// against it, so the answer takes as long either way and does not say which names exist.
let dummyHash: Promise<string> | undefined;
function unknownAccountHash(): Promise<string> {
  dummyHash ??= hashPassword(randomBytes(18).toString('base64'));
  dummyHash.catch(() => (dummyHash = undefined));
  return dummyHash;
}

// With invite-only on, a new account (by password or Google) needs an invite code that works. The
// code is only used up when the account is made (createAccount), so a sign-up that fails for any
// other reason (a taken username) leaves it for the next try.
export async function signUp(
  username: unknown,
  password: unknown,
  invite?: unknown,
  setup?: unknown,
): Promise<Account> {
  const name = normalUsername(username);
  if (typeof password !== 'string' || password.length < 8) {
    throw new AccountError('A password is at least 8 characters');
  }
  const code = await requireInvite(invite, setup);
  return createAccount(name, await hashPassword(password), null, code, setup);
}

// What a new account must show: while no account exists, the setup code (checked again, and used
// up, in the transaction that makes the account); after that, an invite code when invite-only is
// on. Returns the normalised invite code to use up with the account, or null when none is needed.
async function requireInvite(invite: unknown, setup: unknown): Promise<string | null> {
  if (await setupCodeNeeded()) {
    await checkSetupCode(setup);
    return null;
  }
  if (!(await inviteOnly())) return null;
  const code = normalInvite(invite);
  await checkInvite(code);
  return code;
}

// Every new account comes through here, so the first one on a server becomes the Operator.
async function createAccount(
  name: string,
  hash: string | null,
  googleSub: string | null,
  invite: string | null,
  setup: unknown = undefined,
): Promise<Account> {
  const client = await pool.connect();
  try {
    return await transaction(client, async () => {
      // One sign-up at a time, so exactly one first account becomes the Operator.
      await client.query('select pg_advisory_xact_lock(4344)');
      // The first account uses the setup code up; a second one racing for it finds accounts.
      const first = await setupCodeNeeded(client);
      if (first) await checkSetupCode(setup, client);
      // A sign-up that passed on the setup code but lost the race for the first account (or one
      // made as invite-only was switched on) needs an invite like any other.
      if (!first && invite === null && (await inviteOnly(client))) {
        throw new InviteError('Enter an invite code from the Operator');
      }
      const taken = await client.query('select 1 from public.accounts where username = $1', [name]);
      if (taken.rowCount) throw new AccountError('That username is taken');
      const { rows } = await client.query<{ id: string }>(
        `insert into public.accounts (username, password_hash, google_sub, is_operator)
         values ($1, $2, $3, not exists (select 1 from public.accounts where is_operator))
         returning id`,
        [name, hash, googleSub],
      );
      // In the same transaction, so the code is used up exactly when the account exists, and
      // two sign-ups racing for one code cannot both get an account.
      if (invite !== null) await useInvite(client, invite, rows[0]!.id);
      if (first) await useSetupCode(client);
      return { id: rows[0]!.id, username: name, sessionVersion: 0 };
    });
  } catch (e) {
    // Two sign-ups racing for one name: the unique constraint decides.
    if ((e as { code?: string }).code === '23505') throw new AccountError('That username is taken');
    throw e;
  } finally {
    client.release();
  }
}

// The account linked to a Google account, made the first time (with a username from the email
// address, made unique). Says whether a two-factor code is still needed.
export async function googleAccount(
  sub: string,
  email: unknown,
  invite: unknown,
  setup?: unknown,
): Promise<Account & { codeNeeded: boolean }> {
  const existing = await googleLinked(sub);
  if (existing) return existing;
  const code = await requireInvite(invite, setup);
  const base = (
    String(email ?? '')
      .split('@')[0]!
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '') || 'player'
  )
    .slice(0, 15)
    .padEnd(3, '_');
  for (let i = 0; i < 5; i++) {
    const name = i === 0 ? base : `${base}_${randomBytes(2).toString('hex')}`;
    try {
      return { ...(await createAccount(name, null, sub, code, setup)), codeNeeded: false };
    } catch (e) {
      if (!(e instanceof AccountError) || e instanceof InviteError) throw e;
      // Two callbacks for one Google account racing: the other one made it.
      const made = await googleLinked(sub);
      if (made) return made;
    }
  }
  throw new AccountError('Could not make a username. Try again');
}

async function googleLinked(sub: string): Promise<(Account & { codeNeeded: boolean }) | null> {
  const { rows } = await pool.query<{
    id: string;
    username: string;
    session_version: number;
    code_needed: boolean;
  }>(
    `select id, username, session_version, totp_secret is not null as code_needed
     from public.accounts where google_sub = $1`,
    [sub],
  );
  const row = rows[0];
  return row
    ? {
        id: row.id,
        username: row.username,
        sessionVersion: row.session_version,
        codeNeeded: row.code_needed,
      }
    : null;
}

// The second step of a Google sign-in for a Player with two-factor on.
export async function signInWithCode(accountId: string, code: unknown): Promise<Account> {
  const { rows } = await pool.query<{
    username: string;
    totp_secret: string | null;
    session_version: number;
  }>('select username, totp_secret, session_version from public.accounts where id = $1', [
    accountId,
  ]);
  const row = rows[0];
  if (!row) throw new AccountError('Start again');
  if (row.totp_secret) await useCode(accountId, row.totp_secret, code);
  return { id: accountId, username: row.username, sessionVersion: row.session_version };
}

// Runs a password check that counts against the key (an account) and the address from the moment
// it starts, so checks sent side by side are all counted before any is answered. A wrong password
// stays counted; a right one (or a busy server) is taken back, and a right one clears the account.
async function countedPasswordCheck(
  key: string,
  address: string | null,
  check: () => Promise<boolean>,
): Promise<boolean> {
  const wait = Math.max(
    accountFailures.retryAfter(key),
    address === null ? 0 : addressFailures.retryAfter(address),
  );
  if (wait) throw new ThrottledError(wait);
  const counted = [
    accountFailures.attempt(key),
    ...(address === null ? [] : [addressFailures.attempt(address)]),
  ];
  let right: boolean;
  try {
    right = await check();
  } catch (e) {
    // A busy server is not a wrong password.
    for (const attempt of counted) attempt.undo();
    throw e;
  }
  if (right) {
    for (const attempt of counted) attempt.undo();
    accountFailures.clear(key);
  }
  return right;
}

// A Player's current password, asked for before something that would give a way in (adding or
// removing a passkey). Counted like a sign-in, so a stolen session cannot guess it.
export async function checkPasswordOf(
  accountId: string,
  password: unknown,
  address: string | null,
): Promise<void> {
  const { rows } = await pool.query<{ password_hash: string | null }>(
    'select password_hash from public.accounts where id = $1',
    [accountId],
  );
  const hash = rows[0]?.password_hash;
  if (!hash) throw new AccountError('This account has no password. Use a passkey');
  const right = await countedPasswordCheck(`account:${accountId}`, address, async () =>
    typeof password === 'string' ? passwordMatches(password, hash) : false,
  );
  if (!right) throw new GuessError('Wrong password');
}

// A Player with two-factor on must also send the code from their authenticator app; without one
// they are told a code is needed (and get no session). `address` is the throttle key of the
// caller's address, or null when addresses are not counted.
//
// Wrong passwords pause the account (keyed by its id, or by the name as typed when no account has
// it) and the address. A check counts when it starts and is taken back when the password is right,
// so ten sent side by side get no more checks than ten sent one by one.
export async function signIn(
  username: unknown,
  password: unknown,
  code: unknown,
  address: string | null = null,
): Promise<Account | 'code needed'> {
  const name = String(username ?? '')
    .trim()
    .toLowerCase();
  const { rows } = await pool.query<{
    id: string;
    password_hash: string | null;
    totp_secret: string | null;
    session_version: number;
  }>(
    'select id, password_hash, totp_secret, session_version from public.accounts where username = $1',
    [name],
  );
  const row = rows[0];
  const key = row ? `account:${row.id}` : `name:${name}`;
  const right = await countedPasswordCheck(key, address, async () => {
    if (typeof password !== 'string') return false;
    // An account with no password (Google only) is checked against the dummy hash too, so the
    // time taken does not say which names are Google accounts.
    const matches = await passwordMatches(
      password,
      row?.password_hash ?? (await unknownAccountHash()),
    );
    return Boolean(row?.password_hash) && matches;
  });
  if (!right || !row) throw new GuessError('Wrong username or password');
  if (row.totp_secret) {
    if (code === undefined || code === '') return 'code needed';
    await useCode(row.id, row.totp_secret, code);
  }
  return { id: row.id, username: name, sessionVersion: row.session_version };
}

// Wrong codes in a row per account; after five, codes are refused for five minutes, so a code
// cannot be guessed by trying them all.
const wrongCodes = new Map<string, { count: number; until: number }>();

function refuseIfLocked(accountId: string): void {
  const wrong = wrongCodes.get(accountId);
  if (wrong && wrong.until > Date.now()) {
    throw new AccountError('Too many wrong codes. Try again in a few minutes');
  }
}

function wrongCode(accountId: string): never {
  const count = (wrongCodes.get(accountId)?.count ?? 0) + 1;
  wrongCodes.set(accountId, { count, until: count >= 5 ? Date.now() + 300_000 : 0 });
  throw new AccountError('Wrong code');
}

// Accepts a code once: its step must be later than the last step accepted for the account.
async function useCode(accountId: string, secret: string, code: unknown): Promise<void> {
  refuseIfLocked(accountId);
  const step = codeStep(secret, code);
  const used =
    step !== null &&
    (
      await pool.query(
        `update public.accounts set totp_last_step = $2
         where id = $1 and (totp_last_step is null or totp_last_step < $2)`,
        [accountId, step],
      )
    ).rowCount;
  if (!used) wrongCode(accountId);
  wrongCodes.delete(accountId);
}

// Turns two-factor on once the Player has shown their app makes the right codes for the secret.
export async function addTwoFactor(accountId: string, secret: unknown, code: unknown) {
  if (!isTotpSecret(secret)) throw new AccountError('Start again: that secret is not valid');
  const step = codeStep(secret, code);
  if (step === null) throw new AccountError('Wrong code');
  await pool.query(
    'update public.accounts set totp_secret = $2, totp_last_step = $3 where id = $1',
    [accountId, secret, step],
  );
}

// Turning two-factor off takes a current code from the app (any within the allowed drift: the
// Player is signed in already), counted with the wrong codes at sign-in.
export async function removeTwoFactor(accountId: string, code: unknown) {
  const { rows } = await pool.query<{ totp_secret: string | null }>(
    'select totp_secret from public.accounts where id = $1',
    [accountId],
  );
  const secret = rows[0]?.totp_secret;
  if (!secret) return;
  refuseIfLocked(accountId);
  if (codeStep(secret, code) === null) wrongCode(accountId);
  wrongCodes.delete(accountId);
  await pool.query(
    'update public.accounts set totp_secret = null, totp_last_step = null where id = $1',
    [accountId],
  );
}

// Ends every session of the account (sign-out), unless a later one ended them already.
export async function endSessions(accountId: string, version: number): Promise<void> {
  await pool.query(
    `update public.accounts set session_version = session_version + 1
     where id = $1 and session_version = $2`,
    [accountId, version],
  );
}

// Sets a temporary password, clears two-factor and passkeys, ends the Player's sessions and makes
// them choose a new password at their next sign-in. Passkeys go too, so whoever added one with a
// stolen password cannot sign back in after the reset. Returns the temporary password, to be
// shown once.
export async function resetPassword(username: unknown): Promise<string> {
  const temporary = randomBytes(9).toString('base64url');
  const { rows } = await pool.query<{ n: string }>(
    `with reset as (
       update public.accounts set password_hash = $2, totp_secret = null, totp_last_step = null,
         must_change_password = true, session_version = session_version + 1
       where username = $1
       returning id
     ), gone as (
       delete from public.passkeys p using reset where p.account_id = reset.id
     )
     select count(*) as n from reset`,
    [String(username ?? '').toLowerCase(), await hashPassword(temporary)],
  );
  if (!Number(rows[0]!.n)) throw new AccountError('No Player has that username');
  return temporary;
}

// Hands the Operator role to an account, taking it from the one that has it.
export async function makeOperator(username: unknown): Promise<void> {
  const client = await pool.connect();
  try {
    await transaction(client, async () => {
      const name = String(username ?? '').toLowerCase();
      if (
        !(await client.query('select 1 from public.accounts where username = $1', [name])).rowCount
      ) {
        throw new AccountError('No Player has that username');
      }
      await client.query('update public.accounts set is_operator = false where is_operator');
      await client.query('update public.accounts set is_operator = true where username = $1', [
        name,
      ]);
    });
  } finally {
    client.release();
  }
}

// The new password a Player must choose after a reset (only then: there is no other way to change
// a password with just a session).
export async function choosePassword(accountId: string, password: unknown): Promise<void> {
  if (typeof password !== 'string' || password.length < 8) {
    throw new AccountError('A password is at least 8 characters');
  }
  const { rows } = await pool.query<{
    password_hash: string | null;
    must_change_password: boolean;
  }>('select password_hash, must_change_password from public.accounts where id = $1', [accountId]);
  const row = rows[0];
  if (!row?.must_change_password) throw new AccountError('Your password does not need changing');
  if (await passwordMatches(password, row.password_hash)) {
    throw new AccountError('Choose a password other than the temporary one');
  }
  await pool.query(
    'update public.accounts set password_hash = $2, must_change_password = false where id = $1',
    [accountId, await hashPassword(password)],
  );
}

// The session cookie: the account id, its session version and when it was issued, signed with the
// server's secret. A password reset bumps the version, which ends every earlier session.
// On HTTPS the cookie is `__Host-accords_session`, which the browser accepts only from this exact
// host (Secure, Path=/, no Domain), so another site on the same parent domain cannot plant one.
// Over plain HTTP, which cannot hold a __Host- cookie, it stays `accords_session`. Both names are
// read, so nobody is signed out when the name changes.
export const sessionCookie = 'accords_session';
export const hostSessionCookie = '__Host-accords_session';
const sessionDays = 365;

export function sessionToken(secret: string, account: Account): string {
  const body = Buffer.from(
    JSON.stringify({ sub: account.id, v: account.sessionVersion, iat: Date.now() }),
  ).toString('base64url');
  return `${body}.${sign(secret, body)}`;
}

export function sessionAccount(
  secret: string,
  token: string | undefined,
): { id: string; version: number } | null {
  const [body, mac] = (token ?? '').split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { sub, v, iat } = JSON.parse(Buffer.from(body, 'base64url').toString()) as {
    sub: string;
    v?: number;
    iat: number;
  };
  return Date.now() - iat < sessionDays * 86_400_000 ? { id: sub, version: v ?? 0 } : null;
}

// The Set-Cookie headers that sign a Player in. On HTTPS they also clear the old name.
export function sessionCookieHeaders(token: string, secure: boolean): string[] {
  const maxAge = sessionDays * 86_400;
  if (!secure) {
    return [`${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`];
  }
  return [
    `${hostSessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}; Secure`,
    clearedOldSessionCookie,
  ];
}

const clearedOldSessionCookie = `${sessionCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

// The Set-Cookie headers that sign a Player out: both names on HTTPS.
export function clearedSessionCookieHeaders(secure: boolean): string[] {
  return secure
    ? [
        `${hostSessionCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`,
        clearedOldSessionCookie,
      ]
    : [clearedOldSessionCookie];
}

// A short-lived signed value for a cookie (the Google sign-in's state), or null if tampered or old.
export function seal(secret: string, data: object, seconds: number): string {
  const body = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + seconds * 1000 })).toString(
    'base64url',
  );
  return `${body}.${sign(secret, body)}`;
}

export function unseal<T>(secret: string, token: string | undefined): T | null {
  const [body, mac] = (token ?? '').split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString()) as T & { exp: number };
  return data.exp > Date.now() ? data : null;
}

function sign(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}
