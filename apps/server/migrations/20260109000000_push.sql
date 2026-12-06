-- The game service, part: notifications (Web Push).
--
-- Players opt in per device: the browser's push subscription is stored here. The
-- `send-notifications` Edge Function (service role only) asks notification_candidates() who
-- should hear about what, sends it, and claims each (Phase, Seat, kind) in notifications_sent so
-- nobody is told twice. Two kinds: 'new_phase' when a Phase opens, 'deadline_soon' shortly before
-- its Deadline for Seats that have not submitted. It is woken by a trigger when a Phase opens and
-- by a scheduled job every minute (like the resolver, see poke_resolver).

alter table public.phases add column created_at timestamptz not null default now();

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://[^/]+\.[^/]+/' and char_length(endpoint) < 2048),
  p256dh text not null check (char_length(p256dh) < 200),
  auth text not null check (char_length(auth) < 100),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
-- Players read their own subscriptions (to show whether notifications are on); only the functions
-- below write them.
create policy "own subscriptions" on public.push_subscriptions for select
  using (user_id = (select auth.uid()));

create table public.notifications_sent (
  phase_id uuid not null references public.phases (id) on delete cascade,
  seat_id uuid not null references public.seats (id) on delete cascade,
  kind text not null check (kind in ('new_phase', 'deadline_soon')),
  sent_at timestamptz not null default now(),
  primary key (phase_id, seat_id, kind)
);
alter table public.notifications_sent enable row level security;

-- One row per push attempt, for operators and tests. status 'fake' = the local test sender.
create table public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  phase_id uuid,
  kind text not null,
  endpoint text not null,
  payload jsonb not null,
  status text not null check (status in ('sent', 'gone', 'failed', 'fake')),
  created_at timestamptz not null default now()
);
create index push_deliveries_user_idx on public.push_deliveries (user_id, created_at);
alter table public.push_deliveries enable row level security;

-- Turn notifications on for this device. The same browser signing in as someone else moves it.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'Sign in first'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ((select auth.uid()), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;

-- Turn notifications off for this device.
create function public.remove_push_subscription(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions
  where endpoint = p_endpoint and user_id = (select auth.uid());
$$;

-- Who should be told what right now: Players with at least one subscription and a Seat in an
-- unresolved current Phase of a Game in play that is not paused. The Edge Function narrows it to
-- Seats that have Orders to give. 'deadline_soon' is for Seats that have not submitted, in the
-- last hour before the Deadline (a quarter of the Phase length in Game Settings if that is shorter).
-- 'new_phase' is only offered for the first hour of a Phase, so a Player who turns
-- notifications on later is not sent stale news.
create function public.notification_candidates() returns table (
  kind text, phase_id uuid, game_id uuid, game_name text, seat_id uuid, nation text,
  user_id uuid, phase_kind text, season text, year int, deadline timestamptz, state_before jsonb
) language sql stable security definer set search_path = '' as $$
  with live as (
    select p.*, g.name as game_name, s.id as seat_id, s.nation, s.user_id,
           make_interval(mins => case p.kind
             when 'retreats' then g.retreats_minutes
             when 'adjustments' then g.adjustments_minutes
             else g.orders_minutes end) as length
    from public.games g
    join public.phases p on p.id = g.current_phase_id
    join public.seats s on s.game_id = g.id
    where g.status = 'active' and not g.paused and p.resolved_at is null
      and s.user_id is not null
      and exists (select 1 from public.push_subscriptions ps where ps.user_id = s.user_id)
  )
  select 'new_phase', l.id, l.game_id, l.game_name, l.seat_id, l.nation, l.user_id,
         l.kind, l.season, l.year, l.deadline, l.state_before
  from live l
  where l.created_at > now() - interval '1 hour'
    and not exists (select 1 from public.notifications_sent n
                    where n.phase_id = l.id and n.seat_id = l.seat_id and n.kind = 'new_phase')
  union all
  select 'deadline_soon', l.id, l.game_id, l.game_name, l.seat_id, l.nation, l.user_id,
         l.kind, l.season, l.year, l.deadline, l.state_before
  from live l
  where now() < l.deadline
    and now() >= l.deadline - least(interval '1 hour', l.length / 4)
    and not exists (select 1 from public.orders o
                    where o.phase_id = l.id and o.seat_id = l.seat_id and o.submitted)
    and not exists (select 1 from public.notifications_sent n
                    where n.phase_id = l.id and n.seat_id = l.seat_id and n.kind = 'deadline_soon');
$$;

-- Asks the Edge Function to send what is due. Same configuration as the resolver: the function
-- lives next to resolve-phases. Does nothing until configured.
create function public.poke_notifier() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_key text;
begin
  select value into v_url from public.service_config where key = 'resolver_url';
  select value into v_key from public.service_config where key = 'resolver_key';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(
    url := replace(v_url, '/resolve-phases', '/send-notifications'),
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 20000);
end;
$$;

-- A new Phase opened: tell the Seats.
create function public.phase_opened() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.resolved_at is null then perform public.poke_notifier(); end if;
  return null;
end;
$$;
create trigger phase_opened after insert on public.phases
  for each row execute function public.phase_opened();

select cron.schedule('send-notifications', '* * * * *', 'select public.poke_notifier()');

revoke execute on function
  public.save_push_subscription(text, text, text), public.remove_push_subscription(text)
from public, anon;
grant execute on function
  public.save_push_subscription(text, text, text), public.remove_push_subscription(text)
to authenticated;
revoke execute on function
  public.notification_candidates(), public.poke_notifier(), public.phase_opened()
from public, anon, authenticated;
grant execute on function public.notification_candidates() to service_role;
