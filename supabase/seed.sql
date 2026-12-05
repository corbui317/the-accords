-- Seed data for local development: tells the database where the resolve-phases Edge Function is
-- (from inside the database container, through the local API gateway). Seeds never run in production.
insert into public.service_config (key, value) values
  ('resolver_url', 'http://supabase_kong_the-accords:8000/functions/v1/resolve-phases');

-- The key the database sends to those functions lives in Vault. It is stored there by
-- scripts/local-scheduler-key.mjs (run by npm run db:start and db:reset), not here.

-- Local development and tests sign in with passwords, which count as a full session here only.
insert into public.service_config (key, value) values ('allow_password_sessions', 'true');

-- Local development and tests send notifications to a fake sender (they are only recorded in
-- push_deliveries) instead of real push services. NEVER set in production.
insert into public.service_config (key, value) values ('push_sender', 'fake');
