-- The game service, part 3: resolving Phases.
--
-- The rules engine runs in the `resolve-phases` Edge Function. It decides WHAT to resolve and
-- calls resolve_phase (service role only) to store the outcome. Three things wake it up:
--  * a scheduled job (pg_cron) every minute, for Deadlines that have passed;
--  * a trigger when a Seat submits its Orders, so the last submission resolves at once;
--  * tests and operators calling the function directly.
-- All of them end in the same idempotent step, so a double trigger is harmless.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- Where the Edge Function lives and the key to call it with. Local development sets this in
-- supabase/seed.sql; production sets it with scripts/setup-wizard.sh (docs/setup.md).
-- No policies: only the functions below read it.
create table public.service_config (
  key text primary key,
  value text not null
);
alter table public.service_config enable row level security;

-- Asks the Edge Function to look at one Phase, or at every Phase that might be ready.
-- The request is sent when the surrounding transaction commits. Does nothing until configured.
create function public.poke_resolver(p_phase uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_key text;
begin
  select value into v_url from public.service_config where key = 'resolver_url';
  select value into v_key from public.service_config where key = 'resolver_key';
  if v_url is null or v_key is null then return; end if;
  perform net.http_post(
    url := v_url,
    body := case when p_phase is null then '{}'::jsonb else jsonb_build_object('phase_id', p_phase) end,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 20000);
end;
$$;

-- Unresolved current Phases of Games in play that are not paused, and either past their
-- Deadline or with at least one submission. The Edge Function checks the rest.
create function public.candidate_phases() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id
  from public.games g
  join public.phases p on p.id = g.current_phase_id
  where g.status = 'active' and not g.paused and p.resolved_at is null
    and (p.deadline <= now()
         or exists (select 1 from public.orders o where o.phase_id = p.id and o.submitted));
$$;

-- Stores the outcome of a Phase and opens the next one. Idempotent: returns null and changes
-- nothing when the Phase is already resolved, is not the Game's current Phase, or the Game is
-- paused or not in play.
-- p_results: the engine's results; p_next_state: the engine's next state;
-- p_played: Seats that had Orders in; p_missed: Seats that had something to order and did not.
create function public.resolve_phase(
  p_phase uuid, p_results jsonb, p_next_state jsonb, p_played uuid[], p_missed uuid[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ph public.phases;
  g public.games;
  v_next uuid;
  v_kind text := p_next_state ->> 'phase';
begin
  select * into ph from public.phases where id = p_phase;
  if not found then raise exception 'No such Phase'; end if;
  select * into g from public.games where id = ph.game_id for update;
  select * into ph from public.phases where id = p_phase;
  if ph.resolved_at is not null or g.current_phase_id is distinct from ph.id
     or g.status <> 'active' or g.paused then
    return null;
  end if;

  update public.phases set results = p_results, resolved_at = now() where id = ph.id;
  update public.seats set missed_count = 0 where id = any (p_played);
  update public.seats set missed_count = missed_count + 1 where id = any (p_missed);

  -- A finished Game gets a last, already resolved Phase so the final Map has a state to show.
  insert into public.phases (game_id, year, season, kind, deadline, state_before, resolved_at)
  values (
    g.id, (p_next_state ->> 'year')::int, p_next_state ->> 'season', v_kind,
    now() + make_interval(mins => case v_kind
      when 'retreats' then g.retreats_minutes
      when 'adjustments' then g.adjustments_minutes
      else g.orders_minutes end),
    p_next_state,
    case when (p_next_state ->> 'finished')::boolean then now() end)
  returning id into v_next;

  update public.games
  set current_phase_id = v_next,
      status = case when (p_next_state ->> 'finished')::boolean then 'finished' else status end
  where id = g.id;
  return v_next;
end;
$$;

-- A Seat submitting may be the last one: wake the resolver.
create function public.orders_submitted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.submitted then perform public.poke_resolver(new.phase_id); end if;
  return null;
end;
$$;
create trigger orders_submitted after insert or update of submitted on public.orders
  for each row execute function public.orders_submitted();

-- The scheduled job: every minute, look at every Phase that might be ready.
select cron.schedule('resolve-phases', '* * * * *', 'select public.poke_resolver()');

-- Lets tests and operators see that the scheduled job exists and is switched on.
create function public.scheduler_status() returns table (schedule text, active boolean, command text)
language sql stable security definer set search_path = '' as $$
  select j.schedule, j.active, j.command from cron.job j where j.jobname = 'resolve-phases';
$$;

-- Live updates: the Game screen listens for its Game and Phases changing.
alter publication supabase_realtime add table public.games, public.phases;

revoke execute on function
  public.poke_resolver(uuid), public.candidate_phases(),
  public.resolve_phase(uuid, jsonb, jsonb, uuid[], uuid[]),
  public.orders_submitted(), public.scheduler_status()
from public, anon, authenticated;
grant execute on function
  public.poke_resolver(uuid), public.candidate_phases(),
  public.resolve_phase(uuid, jsonb, jsonb, uuid[], uuid[]), public.scheduler_status()
to service_role;
