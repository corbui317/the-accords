import { createHash, randomBytes } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool } from './db.ts';
import { AccountError, InviteError } from './errors.ts';

// Invite codes let one friend sign up. A code is 12 characters from an alphabet without look-alikes
// (60 random bits), shown once when the Operator makes it. Only its SHA-256 is stored, which is
// enough because the code is random: a slow hash would add nothing. A code works once, for seven
// days, unless the Operator revokes it first.
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const inviteDays = 7;

export function newInviteCode(): string {
  // 256 is a multiple of 32, so every character is equally likely.
  const raw = Array.from(randomBytes(12), (b) => alphabet[b % 32]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

// What was typed, as the characters that matter: upper case, without dashes or spaces.
export function normalInvite(code: unknown): string {
  return String(code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function hashOf(normal: string): string {
  return createHash('sha256').update(`accords-invite:${normal}`).digest('hex');
}

// A code that can still be used: not used, not revoked, not expired.
const usable = 'used_at is null and revoked_at is null and expires_at > now()';

// Whether new accounts need an invite code (the Operator's switch, stored in the database).
export async function inviteOnly(db: Pick<PoolClient, 'query'> = pool): Promise<boolean> {
  const { rowCount } = await db.query(
    `select 1 from public.service_config where key = 'invite_only' and value = 'on'`,
  );
  return Boolean(rowCount);
}

export async function setInviteOnly(on: boolean): Promise<void> {
  if (on) {
    await pool.query(
      `insert into public.service_config (key, value) values ('invite_only', 'on')
       on conflict (key) do update set value = 'on'`,
    );
  } else {
    await pool.query(`delete from public.service_config where key = 'invite_only'`);
  }
}

// Refuses a code that does not work now. Does not use it up.
export async function checkInvite(normal: string): Promise<void> {
  if (!normal) throw new InviteError('Enter an invite code from the Operator');
  const { rowCount } = await pool.query(
    `select 1 from public.invites where code_hash = $1 and ${usable}`,
    [hashOf(normal)],
  );
  if (!rowCount)
    throw new InviteError('That invite code does not work. Ask the Operator for a new one', true);
}

// Uses the code up for the account just made (inside the transaction that made it).
export async function useInvite(client: PoolClient, normal: string, accountId: string) {
  const { rowCount } = await client.query(
    `update public.invites set used_by = $2, used_at = now()
     where code_hash = $1 and ${usable}`,
    [hashOf(normal), accountId],
  );
  if (!rowCount) {
    throw new InviteError('That invite code does not work. Ask the Operator for a new one', true);
  }
}

export type Invite = { id: string; createdBy: string; createdAt: string; expiresAt: string };

// Makes a code. It is returned here and nowhere else.
export async function makeInvite(operatorId: string): Promise<{ code: string; expiresAt: string }> {
  const code = newInviteCode();
  const { rows } = await pool.query<{ expires_at: string }>(
    `insert into public.invites (code_hash, created_by, expires_at)
     values ($1, $2, now() + make_interval(days => $3))
     returning expires_at`,
    [hashOf(normalInvite(code)), operatorId, inviteDays],
  );
  return { code, expiresAt: rows[0]!.expires_at };
}

// The codes that have not been used, revoked or expired. The codes themselves are not kept.
export async function unusedInvites(): Promise<Invite[]> {
  const { rows } = await pool.query<Invite>(
    `select i.id, a.username as "createdBy", i.created_at as "createdAt", i.expires_at as "expiresAt"
     from public.invites i join public.accounts a on a.id = i.created_by
     where ${usable.replaceAll(/\b(used_at|revoked_at|expires_at)\b/g, 'i.$1')}
     order by i.created_at desc`,
  );
  return rows;
}

export async function revokeInvite(id: unknown): Promise<void> {
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw new AccountError('No such invite');
  }
  const { rowCount } = await pool.query(
    `update public.invites set revoked_at = now() where id = $1 and used_at is null and revoked_at is null`,
    [id],
  );
  if (!rowCount) throw new AccountError('No such invite');
}
