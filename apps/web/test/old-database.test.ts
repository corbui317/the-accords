import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterAll, describe, expect, it } from 'vitest';
import { adminSql } from './support';

const run = promisify(execFile);
const root = new URL('../../..', import.meta.url).pathname;

// Runs the server's migrations in the app container against another database on the same server.
function migrateIn(database: string) {
  return run(
    'docker',
    [
      ...['compose', 'exec', '-T'],
      ...['-e', `DATABASE_URL=postgres://postgres:accords@db:5432/${database}`],
      ...['app', 'node', '--input-type=module', '-e'],
      "const { migrate, pool } = await import('./apps/server/src/db.ts'); await migrate(); await pool.end();",
    ],
    { cwd: root },
  );
}

describe('a database made by the old migrations', () => {
  afterAll(async () => {
    await adminSql('drop database if exists old_migrations_check');
    await adminSql('drop database if exists new_migrations_check');
  });

  it('stops with the wipe message and changes nothing', async () => {
    await adminSql('drop database if exists old_migrations_check');
    await adminSql('create database old_migrations_check');
    const old = ['psql', '-U', 'postgres', '-d', 'old_migrations_check', '-qAt', '-c'];
    await run(
      'docker',
      [
        ...['compose', 'exec', '-T', 'db', ...old],
        "create table public.accords_migrations (name text primary key, applied_at timestamptz not null default now()); insert into public.accords_migrations (name) values ('20260123000000_game_view.sql')",
      ],
      { cwd: root },
    );
    const failure = await migrateIn('old_migrations_check').then(
      () => null,
      (e: { stderr: string }) => e.stderr,
    );
    expect(failure).toContain('docker compose down -v');

    // The server itself stops with just the message: no stack trace, no unhandled rejection.
    const start = await run(
      'docker',
      [
        ...['compose', 'exec', '-T', '-e', 'PORT=0'],
        ...['-e', 'DATABASE_URL=postgres://postgres:accords@db:5432/old_migrations_check'],
        ...['app', 'node', 'apps/server/src/main.ts'],
      ],
      { cwd: root, timeout: 20_000 },
    ).then(
      () => null,
      (e: { code: number; stderr: string }) => e,
    );
    expect(start?.code).toBe(1);
    expect(start?.stderr.trim()).toMatch(
      /^This database was made by an older version[^\n]*docker compose down -v[^\n]*$/,
    );
    const { stdout } = await run(
      'docker',
      [
        ...['compose', 'exec', '-T', 'db', ...old],
        "select count(*) from pg_tables where schemaname = 'public'",
      ],
      { cwd: root },
    );
    expect(stdout.trim()).toBe('1');
  });

  it('applies the baseline to an empty database, and again without change', async () => {
    await adminSql('drop database if exists new_migrations_check');
    await adminSql('create database new_migrations_check');
    expect((await migrateIn('new_migrations_check')).stdout).toContain('baseline');
    expect((await migrateIn('new_migrations_check')).stdout).not.toContain('Applied');
  });
});

describe('updating a database with a running Europe Game', () => {
  const orrenmark = '20260208000000_orrenmark_map.sql';
  const sql = (query: string) => adminSql(query, 'upgrade_check');
  const europeGame = () =>
    sql(`select to_jsonb(g) as game,
      (select jsonb_agg(s order by s.nation) from public.seats s where s.game_id = g.id) as seats,
      (select jsonb_agg(p) from public.phases p where p.game_id = g.id) as phases,
      (select to_jsonb(m) from public.map_starts m where m.map_id = g.map_id) as start
      from public.games g`);

  afterAll(() => adminSql('drop database if exists upgrade_check'));

  it('adds Orrenmark and leaves the Game unchanged', async () => {
    await adminSql('drop database if exists upgrade_check');
    await adminSql('create database upgrade_check');
    await migrateIn('upgrade_check');
    // Back to how the database was before Orrenmark.
    await sql(`delete from public.map_starts where map_id = 'orrenmark';
      delete from public.accords_migrations where name = '${orrenmark}'`);
    await sql(`insert into public.accounts (id, username)
        values ('00000000-0000-0000-0000-000000000001', 'upgrader');
      select set_config('accords.player_id', '00000000-0000-0000-0000-000000000001', false);
      select public.start_game(public.create_game('Old Europe', '{}'))`);
    const before = await europeGame();
    expect(before).toMatchObject([{ game: { map_id: 'europe', status: 'active' } }]);

    expect((await migrateIn('upgrade_check')).stdout).toContain(`Applied migration ${orrenmark}`);
    expect(await europeGame()).toEqual(before);
  });
});
