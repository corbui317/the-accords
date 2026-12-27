import { createHash, createHmac } from 'node:crypto';
import type { PoolClient } from 'pg';
import { pool, serverSecret } from './db.ts';
import { SetupError } from './errors.ts';
import { normalInvite } from './invites.ts';

// The setup code closes the gap before the first account exists: with no accounts, whoever reaches
// the server first would become its Operator. Until the first account is made, sign-up (password
// or Google) needs this code, which the server prints to its log (`docker compose logs app`).
//
// The code is 60 random bits, derived from a secret kept in the database, so the same code is
// printed again on every restart until it is used. Its SHA-256 is what sign-up is checked against
// (service_config, key 'setup_code_hash'). Making the first account deletes the hash and the
// secret, so the code stops working and a later server with no accounts gets a new one.
//
// The tests switch the code off (service_config 'setup_code' = 'off', never set by an Operator),
// like the other test-only switches in service_config.
const secretName = 'setup_code';

type Queryable = Pick<PoolClient, 'query'>;

function hashOf(normal: string): string {
  return createHash('sha256').update(`accords-setup:${normal}`).digest('hex');
}

// The code in the shape of an invite code: 12 characters in groups of four.
function deriveCode(secret: string): string {
  const mac = createHmac('sha256', secret).update('accords-setup-code').digest();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const raw = Array.from(mac.subarray(0, 12), (b) => alphabet[b % 32]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

// Whether the next sign-up must give the setup code: no account exists yet (and the tests have
// not switched it off). Inside the sign-up transaction this is asked again under the lock.
export async function setupCodeNeeded(db: Queryable = pool): Promise<boolean> {
  const { rowCount } = await db.query(
    `select 1 where not exists (select 1 from public.accounts)
       and not exists (select 1 from public.service_config where key = 'setup_code' and value = 'off')`,
  );
  return Boolean(rowCount);
}

// Makes sure the hash for the current code is stored and returns the code, or null when it is not
// needed. Run at start, so the code is printed.
export async function setupCode(): Promise<string | null> {
  if (!(await setupCodeNeeded())) return null;
  const code = deriveCode(await serverSecret(secretName));
  await pool.query(
    `insert into public.service_config (key, value) values ('setup_code_hash', $1)
     on conflict (key) do update set value = excluded.value`,
    [hashOf(normalInvite(code))],
  );
  return code;
}

export async function announceSetupCode(): Promise<void> {
  const code = await setupCode();
  if (code) console.log(`Setup code for the first account: ${code}`);
}

// Refuses a missing or wrong code. A missing one is only a Player who has not been told yet; a
// wrong one (`guess`) counts against the address. Given a client (the sign-up transaction, which
// holds the sign-up lock), it only compares through that client: taking a second connection from
// the pool there could wait forever once every pooled connection waits on the lock.
export async function checkSetupCode(given: unknown, db?: Queryable): Promise<string> {
  const normal = normalInvite(given);
  if (!normal) {
    throw new SetupError('Enter the setup code from the server log (docker compose logs app)');
  }
  if (!db) await setupCode();
  const { rowCount } = await (db ?? pool).query(
    `select 1 from public.service_config where key = 'setup_code_hash' and value = $1`,
    [hashOf(normal)],
  );
  if (!rowCount) throw new SetupError('That setup code does not work', true);
  return normal;
}

// Uses the code up, in the transaction that makes the first account.
export async function useSetupCode(db: Queryable): Promise<void> {
  await db.query(`delete from public.service_config where key = 'setup_code_hash'`);
  await db.query(`delete from public.server_secrets where name = $1`, [secretName]);
}
