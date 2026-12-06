-- Optional two-factor per Player (ADR 0010), checked by the app server at sign-in: the secret of
-- their authenticator app, and the last 30 s step whose code was accepted, so no code works twice.
alter table public.accounts
  add column totp_secret text,
  add column totp_last_step bigint;

-- Supabase MFA's checks (20260108000000_second_factor.sql) are no longer used by anything.
alter role authenticator reset pgrst.db_pre_request;
drop function public.require_second_factor();
drop function public.session_ok();
drop function public.second_factor_ok();
