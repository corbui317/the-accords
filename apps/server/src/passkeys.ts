import { isIP } from 'node:net';
import type { IncomingMessage } from 'node:http';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
  WebAuthnCredential,
} from '@simplewebauthn/server';
import { pool, transaction } from './db.ts';
import { AccountError } from './errors.ts';

// Passkeys sign a Player in with a key on their device instead of a password (ADR 0010). They need
// HTTPS, so every route answers only when the request came in over it.
//
//   - The relying party ID is the request's host and the expected origin is `https://<host>`.
//   - A server-made challenge is used once and only within five minutes (Challenges below).
//   - A Player holds up to 20. Adding or removing one needs the current password or a passkey
//     assertion made for that request, so a stolen session alone cannot add its own way in.
//   - The signature counter is checked and stored at every sign-in.
//   - User verification (PIN, fingerprint, face) is required: a passkey stands in for a password.

export const maxPasskeys = 20;
const challengeMs = 5 * 60_000;

export type RelyingParty = { rpID: string; origin: string };

// Where the request came in as an HTTPS site with a domain name (an IP address cannot be an RP ID),
// or null: then passkeys are not offered at all.
export function relyingParty(req: IncomingMessage): RelyingParty | null {
  if (req.headers['x-forwarded-proto'] !== 'https') return null;
  const host = req.headers.host?.toLowerCase();
  if (!host) return null;
  const name = host.replace(/:\d+$/, '');
  if (!name || isIP(name) || name.startsWith('[')) return null;
  return { rpID: name, origin: `https://${host}` };
}

// Challenges the server has made and not yet had answered. In memory: a restart only means a
// Player starts the prompt again. Bounded, oldest out first, and each owner (an account, or the
// address asking for a sign-in) holds at most `perOwner`, so one caller cannot push out everyone
// else's.
type Purpose = 'register' | 'sign-in' | 'add' | 'remove';
export class Challenges {
  private pending = new Map<
    string,
    { purpose: Purpose; accountId: string | null; owner: string | null; until: number }
  >();
  private now: () => number;
  private max: number;
  private perOwner: number;
  constructor(now: () => number = Date.now, max = 5000, perOwner = 8) {
    this.now = now;
    this.max = max;
    this.perOwner = perOwner;
  }

  // `owner` defaults to the account; null means no per-owner limit.
  issue(
    challenge: string,
    purpose: Purpose,
    accountId: string | null,
    owner: string | null = accountId,
  ): void {
    const now = this.now();
    if (owner !== null) {
      const mine = [...this.pending].filter(([, c]) => c.owner === owner);
      for (const [key] of mine.slice(0, Math.max(0, mine.length - this.perOwner + 1))) {
        this.pending.delete(key);
      }
    }
    for (const [key, c] of this.pending) {
      if (c.until > now && this.pending.size < this.max) break;
      this.pending.delete(key);
    }
    this.pending.set(challenge, { purpose, accountId, owner, until: now + challengeMs });
  }

  // True once for a challenge made for this purpose and account; it is spent either way.
  take(challenge: string, purpose: Purpose, accountId: string | null): boolean {
    const c = this.pending.get(challenge);
    this.pending.delete(challenge);
    return Boolean(c && c.until > this.now() && c.purpose === purpose && c.accountId === accountId);
  }
}
// Challenges for a signed-in Player (adding, proving) and for anyone signing in are kept apart, so
// asking for sign-in options, which needs no account, cannot push out a Player's own.
export const challenges = new Challenges();
const signInChallenges = new Challenges();
const storeFor = (purpose: Purpose) => (purpose === 'sign-in' ? signInChallenges : challenges);

export type PasskeyInfo = {
  id: string;
  createdAt: string;
  lastUsedAt: string | null;
  transports: string[];
};

export async function listPasskeys(accountId: string): Promise<PasskeyInfo[]> {
  const { rows } = await pool.query<PasskeyInfo>(
    `select id, created_at as "createdAt", last_used_at as "lastUsedAt", transports
     from public.passkeys where account_id = $1 order by created_at`,
    [accountId],
  );
  return rows;
}

type Row = {
  id: string;
  account_id: string;
  credential_id: string;
  public_key: string;
  counter: string;
  transports: string[];
};

const credentialOf = (row: Row): WebAuthnCredential => ({
  id: row.credential_id,
  publicKey: Buffer.from(row.public_key, 'base64url'),
  counter: Number(row.counter),
  transports: row.transports,
});

async function rowsOf(accountId: string): Promise<Row[]> {
  const { rows } = await pool.query<Row>('select * from public.passkeys where account_id = $1', [
    accountId,
  ]);
  return rows;
}

// Options for the browser to add a passkey. The caller has already checked the Player's proof.
export async function registrationOptions(
  rp: RelyingParty,
  account: { id: string; username: string },
) {
  const existing = await rowsOf(account.id);
  if (existing.length >= maxPasskeys) {
    throw new AccountError(`You can have at most ${maxPasskeys} passkeys. Remove one first`);
  }
  const options = await generateRegistrationOptions({
    rpName: 'The Accords',
    rpID: rp.rpID,
    userName: account.username,
    userID: Buffer.from(account.id.replaceAll('-', ''), 'hex'),
    attestationType: 'none',
    excludeCredentials: existing.map((r) => ({ id: r.credential_id, transports: r.transports })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  challenges.issue(options.challenge, 'register', account.id);
  return options;
}

export async function addPasskey(
  rp: RelyingParty,
  accountId: string,
  response: unknown,
): Promise<PasskeyInfo[]> {
  const verified = await verifyRegistrationResponse({
    response: response as RegistrationResponseJSON,
    expectedChallenge: (c) => challenges.take(c, 'register', accountId),
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    requireUserVerification: true,
  }).catch(() => null);
  if (!verified?.verified) throw new AccountError('That passkey could not be added. Try again');
  const { credential } = verified.registrationInfo;
  const transports = (response as RegistrationResponseJSON).response.transports ?? [];
  const client = await pool.connect();
  try {
    await transaction(client, async () => {
      // One change at a time per account, so two at once cannot both slip under the limit.
      await client.query('select 1 from public.accounts where id = $1 for update', [accountId]);
      const { rows } = await client.query<{ n: string }>(
        'select count(*) as n from public.passkeys where account_id = $1',
        [accountId],
      );
      if (Number(rows[0]!.n) >= maxPasskeys) {
        throw new AccountError(`You can have at most ${maxPasskeys} passkeys. Remove one first`);
      }
      await client.query(
        `insert into public.passkeys (account_id, credential_id, public_key, counter, transports)
         values ($1, $2, $3, $4, $5)`,
        [
          accountId,
          credential.id,
          Buffer.from(credential.publicKey).toString('base64url'),
          credential.counter,
          transports.slice(0, 8).map((t) => String(t).slice(0, 16)),
        ],
      );
    });
  } catch (e) {
    if ((e as { code?: string }).code === '23505') {
      throw new AccountError('That passkey is already added');
    }
    throw e;
  } finally {
    client.release();
  }
  return listPasskeys(accountId);
}

// Takes a passkey away, unless it is the only way the Player can sign in (no password, one passkey).
export async function removePasskey(accountId: string, id: unknown): Promise<PasskeyInfo[]> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AccountError('No such passkey');
  }
  const client = await pool.connect();
  try {
    await transaction(client, async () => {
      const { rows } = await client.query<{ has_password: boolean }>(
        'select password_hash is not null as has_password from public.accounts where id = $1 for update',
        [accountId],
      );
      const count = await client.query<{ n: string }>(
        'select count(*) as n from public.passkeys where account_id = $1',
        [accountId],
      );
      if (!rows[0]?.has_password && Number(count.rows[0]!.n) <= 1) {
        throw new AccountError('That passkey is your only way to sign in, so it cannot be removed');
      }
      const gone = await client.query(
        'delete from public.passkeys where id = $1 and account_id = $2',
        [id, accountId],
      );
      if (!gone.rowCount) throw new AccountError('No such passkey');
    });
  } finally {
    client.release();
  }
  return listPasskeys(accountId);
}

// Options for a passkey assertion that proves the Player is there for one change (`add` or
// `remove`). Only their own passkeys are offered.
export async function proofOptions(rp: RelyingParty, accountId: string, action: unknown) {
  if (action !== 'add' && action !== 'remove')
    throw new AccountError('Say what the passkey is for');
  const own = await rowsOf(accountId);
  if (own.length === 0) throw new AccountError('You have no passkey to confirm with');
  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    userVerification: 'required',
    allowCredentials: own.map((r) => ({ id: r.credential_id, transports: r.transports })),
  });
  challenges.issue(options.challenge, action, accountId);
  return options;
}

// Checks an assertion, spends its challenge and stores the new counter. Returns the account that
// owns the credential. `accountId` limits it to that account's own passkeys (a proof), or is null
// for a sign-in, which finds the account from the credential.
async function verifyAssertion(
  rp: RelyingParty,
  response: unknown,
  purpose: Purpose,
  accountId: string | null,
): Promise<string> {
  const given = response as AuthenticationResponseJSON | null;
  if (!given || typeof given.id !== 'string') throw new AccountError('That passkey did not work');
  const { rows } = await pool.query<Row>(
    'select * from public.passkeys where credential_id = $1 and ($2::uuid is null or account_id = $2)',
    [given.id, accountId],
  );
  const row = rows[0];
  if (!row) {
    // Spend the challenge anyway, as a wrong answer would have.
    const spent = challengeOf(given);
    if (spent) storeFor(purpose).take(spent, purpose, accountId);
    throw new AccountError('That passkey is not known here');
  }
  const verified = await verifyAuthenticationResponse({
    response: given,
    expectedChallenge: (c) => storeFor(purpose).take(c, purpose, accountId),
    expectedOrigin: rp.origin,
    expectedRPID: rp.rpID,
    credential: credentialOf(row),
    requireUserVerification: true,
  }).catch(() => null);
  if (!verified?.verified) throw new AccountError('That passkey did not work');
  // The counter must still be what was checked, so two uses at once cannot both pass.
  const stored = await pool.query(
    `update public.passkeys set counter = $2, last_used_at = now()
     where id = $1 and counter = $3`,
    [row.id, verified.authenticationInfo.newCounter, row.counter],
  );
  if (!stored.rowCount) throw new AccountError('That passkey did not work. Try again');
  return row.account_id;
}

// The challenge a browser signed, read from its client data (to spend it when the credential is
// unknown, so a probe costs the same as a real try).
function challengeOf(response: AuthenticationResponseJSON): string | null {
  try {
    const data = JSON.parse(Buffer.from(response.response.clientDataJSON, 'base64url').toString());
    return typeof data.challenge === 'string' ? data.challenge : null;
  } catch {
    return null;
  }
}

// `address` is the caller's throttle key (null when addresses are not counted): each address holds
// only a few sign-in challenges at once.
export async function signInOptions(rp: RelyingParty, address: string | null) {
  const options = await generateAuthenticationOptions({
    rpID: rp.rpID,
    userVerification: 'required',
  });
  signInChallenges.issue(options.challenge, 'sign-in', null, address);
  return options;
}

export type PasskeyAccount = {
  id: string;
  username: string;
  sessionVersion: number;
  codeNeeded: boolean;
};

// A passkey sign-in: the account, and whether its two-factor code is still needed.
export async function signInWithPasskey(
  rp: RelyingParty,
  response: unknown,
): Promise<PasskeyAccount> {
  const accountId = await verifyAssertion(rp, response, 'sign-in', null);
  const { rows } = await pool.query<{
    username: string;
    session_version: number;
    code_needed: boolean;
  }>(
    `select username, session_version, totp_secret is not null as code_needed
     from public.accounts where id = $1`,
    [accountId],
  );
  const row = rows[0];
  if (!row) throw new AccountError('That passkey did not work');
  return {
    id: accountId,
    username: row.username,
    sessionVersion: row.session_version,
    codeNeeded: row.code_needed,
  };
}

// A fresh assertion standing in for the password, for one change.
export async function proveWithPasskey(
  rp: RelyingParty,
  accountId: string,
  action: 'add' | 'remove',
  response: unknown,
): Promise<void> {
  await verifyAssertion(rp, response, action, accountId);
}
