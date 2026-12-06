import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { pool, transaction } from './db.ts';
import { codeStep, isTotpSecret } from './totp.ts';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export class AccountError extends Error {}

export type Account = { id: string; username: string };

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
  const hash = await scryptAsync(password, salt, 64);
  return `scrypt:${salt.toString('base64')}:${hash.toString('base64')}`;
}

export async function passwordMatches(password: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

export async function signUp(username: unknown, password: unknown): Promise<Account> {
  const name = normalUsername(username);
  if (typeof password !== 'string' || password.length < 8) {
    throw new AccountError('A password is at least 8 characters');
  }
  const hash = await hashPassword(password);
  const client = await pool.connect();
  try {
    return await transaction(client, async () => {
      const taken = await client.query('select 1 from public.accounts where username = $1', [name]);
      if (taken.rowCount) throw new AccountError('That username is taken');
      const { rows } = await client.query<{ id: string }>(
        'insert into auth.users default values returning id',
      );
      const id = rows[0]!.id;
      await client.query(
        'insert into public.accounts (id, username, password_hash) values ($1, $2, $3)',
        [id, name, hash],
      );
      return { id, username: name };
    });
  } catch (e) {
    // Two sign-ups racing for one name: the unique constraint decides.
    if ((e as { code?: string }).code === '23505') throw new AccountError('That username is taken');
    throw e;
  } finally {
    client.release();
  }
}

// A Player with two-factor on must also send the code from their authenticator app; without one
// they are told a code is needed (and get no session).
export async function signIn(
  username: unknown,
  password: unknown,
  code: unknown,
): Promise<Account | 'code needed'> {
  const name = String(username ?? '')
    .trim()
    .toLowerCase();
  const { rows } = await pool.query<{
    id: string;
    password_hash: string;
    totp_secret: string | null;
  }>('select id, password_hash, totp_secret from public.accounts where username = $1', [name]);
  const row = rows[0];
  if (
    !row ||
    typeof password !== 'string' ||
    !(await passwordMatches(password, row.password_hash))
  ) {
    throw new AccountError('Wrong username or password');
  }
  if (row.totp_secret) {
    if (code === undefined || code === '') return 'code needed';
    await useCode(row.id, row.totp_secret, code);
  }
  return { id: row.id, username: name };
}

// Wrong codes in a row per account; after five, codes are refused for five minutes, so a code
// cannot be guessed by trying them all.
const wrongCodes = new Map<string, { count: number; until: number }>();

// Accepts a code once: its step must be later than the last step accepted for the account.
async function useCode(accountId: string, secret: string, code: unknown): Promise<void> {
  const wrong = wrongCodes.get(accountId);
  if (wrong && wrong.until > Date.now()) {
    throw new AccountError('Too many wrong codes. Try again in a few minutes');
  }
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
  if (!used) {
    const count = (wrong?.count ?? 0) + 1;
    wrongCodes.set(accountId, { count, until: count >= 5 ? Date.now() + 300_000 : 0 });
    throw new AccountError('Wrong code');
  }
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

export async function removeTwoFactor(accountId: string) {
  await pool.query(
    'update public.accounts set totp_secret = null, totp_last_step = null where id = $1',
    [accountId],
  );
}

// The session cookie: the account id and when it was issued, signed with the server's secret.
export const sessionCookie = 'accords_session';
const sessionDays = 365;

export function sessionToken(secret: string, accountId: string): string {
  const body = Buffer.from(JSON.stringify({ sub: accountId, iat: Date.now() })).toString(
    'base64url',
  );
  return `${body}.${sign(secret, body)}`;
}

export function sessionAccountId(secret: string, token: string | undefined): string | null {
  const [body, mac] = (token ?? '').split('.');
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(secret, body));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const { sub, iat } = JSON.parse(Buffer.from(body, 'base64url').toString()) as {
    sub: string;
    iat: number;
  };
  return Date.now() - iat < sessionDays * 86_400_000 ? sub : null;
}

export function sessionCookieHeader(token: string, secure: boolean): string {
  return `${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sessionDays * 86_400}${secure ? '; Secure' : ''}`;
}

export function clearedSessionCookieHeader(): string {
  return `${sessionCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

function sign(secret: string, body: string): string {
  return createHmac('sha256', secret).update(body).digest('base64url');
}
