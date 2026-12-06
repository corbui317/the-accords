-- Review fix: resolve_phase committed whatever the Edge Function had decided, even when the
-- Deadline was extended or an Order was saved after the function read them. The function now
-- passes what it saw (the Phase's Deadline, and how many Orders rows there were and when the
-- latest was updated) and resolve_phase, which holds the Game lock, returns null without
-- changing anything when either has moved on. The next run of the resolver looks again.
drop function public.resolve_phase(uuid, jsonb, jsonb, uuid[], uuid[]);
create function public.resolve_phase(
  p_phase uuid, p_results jsonb, p_next_state jsonb, p_played uuid[], p_missed uuid[],
  p_deadline timestamptz, p_orders_count int, p_orders_seen timestamptz
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ph public.phases;
  g public.games;
  v_next uuid;
  v_kind text := p_next_state ->> 'phase';
  v_count int;
  v_latest timestamptz;
begin
  select * into ph from public.phases where id = p_phase;
  if not found then raise exception 'No such Phase'; end if;
  select * into g from public.games where id = ph.game_id for update;
  select * into ph from public.phases where id = p_phase;
  if ph.resolved_at is not null or g.current_phase_id is distinct from ph.id
     or g.status <> 'active' or g.paused then
    return null;
  end if;
  -- Orders are only changed under the Game lock, so what we count now is final.
  select count(*), max(updated_at) into v_count, v_latest from public.orders where phase_id = ph.id;
  if ph.deadline is distinct from p_deadline
     or v_count is distinct from p_orders_count
     or v_latest is distinct from p_orders_seen then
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

revoke execute on function
  public.resolve_phase(uuid, jsonb, jsonb, uuid[], uuid[], timestamptz, int, timestamptz)
from public, anon, authenticated;
grant execute on function
  public.resolve_phase(uuid, jsonb, jsonb, uuid[], uuid[], timestamptz, int, timestamptz)
to service_role;
