-- Stands in for the parts of Supabase that the migrations in supabase/migrations expect, so they
-- apply to plain Postgres. Runs on every start before the migrations, so it must be safe to repeat.
--
-- A request made for a signed-in Player runs in a transaction with
--   set local role authenticated;
--   select set_config('request.jwt.claims', '{"sub": "<player id>", "role": "authenticated"}', true);
-- so row-level security and auth.uid() work as they did on Supabase (see asPlayer in src/db.ts).

do $$
declare
  r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'authenticator'] loop
    if not exists (select from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
end;
$$;

-- Supabase's default grants: the API roles may use what the migrations create, and row-level
-- security (plus the migrations' own revokes) decides the rest.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

-- One row per account. Usernames and password hashes live in public.accounts.
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create or replace function auth.uid() returns uuid
language sql stable as $$
  select (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid
$$;

-- Supabase-only pieces, stubbed until the migration that removes them (ticket #45): the scheduled
-- jobs are recorded but never run, HTTP calls do nothing, and Vault is empty. The runner skips the
-- `create extension` lines for pg_cron and pg_net.
create schema if not exists cron;
create table if not exists cron.job (
  jobid bigserial primary key,
  jobname text unique,
  schedule text not null,
  command text not null,
  active boolean not null default true
);
create or replace function cron.schedule(job_name text, schedule text, command text) returns bigint
language sql as $$
  insert into cron.job (jobname, schedule, command) values (job_name, schedule, command)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command
  returning jobid
$$;

create schema if not exists net;
create or replace function net.http_post(
  url text,
  body jsonb default '{}',
  params jsonb default '{}',
  headers jsonb default '{}',
  timeout_milliseconds integer default 5000
) returns bigint
language sql as $$ select null::bigint $$;

create schema if not exists vault;
create table if not exists vault.decrypted_secrets (name text primary key, decrypted_secret text);

do $$
begin
  if not exists (select from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end;
$$;
