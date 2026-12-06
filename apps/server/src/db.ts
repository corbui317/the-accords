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

const compatSql = new URL('../sql/compat.sql', import.meta.url);
const migrationsDir = new URL('../migrations/', import.meta.url);

// The early migrations create pg_cron and pg_net, which plain Postgres does not have and nothing
// needs any more (the app server resolves Phases itself).
const hostedExtension = /^create extension if not exists (pg_cron|pg_net);$/gm;

// Applies the stand-ins in sql/compat.sql, then every migration not applied before, in order, each in its
// own transaction and recorded in accords_migrations. An advisory lock keeps two starts apart.
export async function migrate(): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('select pg_advisory_lock(4343)');
    await client.query(await readFile(compatSql, 'utf8'));
    await client.query(
      'create table if not exists public.accords_migrations (name text primary key, applied_at timestamptz not null default now())',
    );
    const applied = new Set(
      (await client.query<{ name: string }>('select name from public.accords_migrations')).rows.map(
        (r) => r.name,
      ),
    );
    const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const name of files) {
      if (applied.has(name)) continue;
      const sql = (await readFile(new URL(name, migrationsDir), 'utf8')).replace(
        hostedExtension,
        '',
      );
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

// Runs fn as a signed-in Player: row-level security applies and auth.uid() is their id.
export async function asPlayer<T>(
  playerId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    return await transaction(client, async () => {
      await client.query('set local role authenticated');
      await client.query(`select set_config('request.jwt.claims', $1, true)`, [
        JSON.stringify({ sub: playerId, role: 'authenticated' }),
      ]);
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
