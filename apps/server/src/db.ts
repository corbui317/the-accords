import { randomBytes } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import type { PoolClient } from 'pg';

export const pool = new pg.Pool({
  connectionString:
    process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5432/postgres',
});
// An idle client losing its connection (the database restarting) is logged, not fatal: the pool
// drops it and connects again when next asked.
pool.on('error', (err) => console.error('Database connection error:', err.message));

// A database this server cannot use; the message tells the Operator what to do.
export class OldDatabaseError extends Error {}

const migrationsDir = new URL('../migrations/', import.meta.url);

// Applies every migration not applied before, in order, each in its own transaction and recorded in
// accords_migrations. An advisory lock keeps two starts apart. A database that recorded migrations
// this server does not have was made by the old migrations (before the plain-Postgres baseline,
// ADR 0012): there is no conversion, so it stops with the way out.
export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock(4343)');
    await client.query(
      'create table if not exists public.accords_migrations (name text primary key, applied_at timestamptz not null default now())',
    );
    const applied = (
      await client.query<{ name: string }>('select name from public.accords_migrations')
    ).rows.map((r) => r.name);
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    if (applied.some((name) => !files.includes(name))) {
      throw new OldDatabaseError(
        'This database was made by an older version of The Accords and cannot be converted. ' +
          'Wipe it and start again with: docker compose down -v (this deletes every Game and account).',
      );
    }
    for (const name of files) {
      if (applied.includes(name)) continue;
      const sql = await readFile(new URL(name, migrationsDir), 'utf8');
      await transaction(client, async () => {
        await client.query(sql);
        await client.query('insert into public.accords_migrations (name) values ($1)', [name]);
      });
      console.log(`Applied migration ${name}`);
    }
  } finally {
    await client.query('select pg_advisory_unlock(4343)').catch(() => {});
    client.release();
  }
}

// Reads a generated secret, making it on first use (32 random bytes unless `make` says otherwise).
export async function serverSecret(
  name: string,
  make = () => randomBytes(32).toString('base64url'),
): Promise<string> {
  await pool.query(
    'insert into public.server_secrets (name, value) values ($1, $2) on conflict (name) do nothing',
    [name, make()],
  );
  const { rows } = await pool.query<{ value: string }>(
    'select value from public.server_secrets where name = $1',
    [name],
  );
  return rows[0]!.value;
}

// Runs fn as a signed-in Player: row-level security applies and current_player() is their id.
export async function asPlayer<T>(
  playerId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    return await transaction(client, async () => {
      await client.query('set local role accords_player');
      await client.query(`select set_config('accords.player_id', $1, true)`, [playerId]);
      return fn(client);
    });
  } finally {
    client.release();
  }
}

export async function transaction<T>(client: PoolClient, fn: () => Promise<T>): Promise<T> {
  await client.query('begin');
  try {
    const result = await fn();
    await client.query('commit');
    return result;
  } catch (e) {
    await client.query('rollback');
    throw e;
  }
}
