-- Seed data for local development: tells the database where the resolve-phases Edge Function is
-- (from inside the database container, through the local API gateway). The key is the well-known
-- local development service key, not a secret. Seeds never run in production.
insert into public.service_config (key, value) values
  ('resolver_url', 'http://supabase_kong_the-accords:8000/functions/v1/resolve-phases'),
  ('resolver_key', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU');

-- Local development and tests sign in with passwords, which count as a full session here only.
insert into public.service_config (key, value) values ('allow_password_sessions', 'true');

-- Local development and tests send notifications to a fake sender (they are only recorded in
-- push_deliveries) instead of real push services. NEVER set in production.
insert into public.service_config (key, value) values ('push_sender', 'fake');
