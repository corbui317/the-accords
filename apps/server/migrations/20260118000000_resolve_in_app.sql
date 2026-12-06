-- Phases are resolved inside the app server (ADR 0009): a timer there resolves every Phase past its
-- Deadline each minute. The database no longer calls out over HTTP. poke_resolver and
-- poke_notifier, still called by the triggers and set_paused, now send a NOTIFY (delivered when the
-- transaction commits) that the app server listens for: `resolve_phase` with a Phase id (or empty
-- for every open Phase), so the last Seat to submit resolves the Phase at once, and
-- `send_notifications` when a Phase opens. The scheduled jobs, pg_net, Vault, the scheduler key and
-- the resolver_url row go.

delete from cron.job where jobname in ('resolve-phases', 'send-notifications');
drop function public.scheduler_status();
delete from public.service_config where key in ('resolver_url', 'resolver_key');

create or replace function public.poke_resolver(p_phase uuid default null) returns void
language sql security definer set search_path = '' as $$
  select pg_notify('resolve_phase', coalesce(p_phase::text, ''));
$$;

create or replace function public.poke_notifier() returns void
language sql security definer set search_path = '' as $$
  select pg_notify('send_notifications', '');
$$;

-- The stand-ins earlier versions of the app server made for pg_net and Vault.
drop schema if exists net cascade;
drop schema if exists vault cascade;
