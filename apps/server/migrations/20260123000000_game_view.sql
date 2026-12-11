-- One read for the Game screen: everything it shows for one Game, as the signed-in Player.
-- can_order says whether save_orders would accept Orders now (orders_target's refusals: a Seat
-- held, the Game in play, this the open Phase, not paused, before the Deadline), so the browser
-- does not work it out itself. Past Phases come without their results; phase_results reads those
-- on demand. arrived_by is the results of the Phase before this one, for the arrows on the Map.
-- Invites are the Host's only. Returns null for anyone who is not in the Game.

create function public.game_view(p_game uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  g public.games;
  ph public.phases;
  v_seat public.seats;
  v_open boolean;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game;
  if not found or not public.is_game_member(p_game) then return null; end if;
  select * into ph from public.phases where id = g.current_phase_id;
  select * into v_seat from public.seats where game_id = p_game and user_id = me;
  v_open := g.status = 'active' and ph.id is not null;
  return jsonb_build_object(
    'game', to_jsonb(g),
    'seats', (select coalesce(jsonb_agg(to_jsonb(s) order by s.nation), '[]')
              from public.seats s where s.game_id = p_game),
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
                  'game_id', m.game_id, 'user_id', m.user_id,
                  'profiles', jsonb_build_object('display_name', p.display_name))), '[]')
                from public.game_members m
                left join public.profiles p on p.id = m.user_id where m.game_id = p_game),
    'phase', to_jsonb(ph),
    'my_orders', (select to_jsonb(o) from public.orders o
                  where v_open and o.phase_id = ph.id and o.seat_id = v_seat.id),
    'submissions', (select coalesce(jsonb_agg(jsonb_build_object(
                      'seat_id', s.id, 'submitted', coalesce(o.submitted, false))), '[]')
                    from public.seats s
                    left join public.orders o on o.phase_id = ph.id and o.seat_id = s.id
                    where v_open and s.game_id = p_game and s.user_id is not null),
    'draw_votes', (select coalesce(jsonb_agg(to_jsonb(v)), '[]') from public.draw_votes v
                   where v_open and v.phase_id = ph.id),
    'invites', (select coalesce(jsonb_agg(jsonb_build_object('nation', s.nation, 'code', i.code)), '[]')
                from public.seats s join public.seat_invites i on i.seat_id = s.id
                where g.host_id = me and s.game_id = p_game),
    'can_order', coalesce(
      v_open and v_seat.id is not null and ph.resolved_at is null
        and not g.paused and now() < ph.deadline, false),
    'past_phases', (select coalesce(jsonb_agg(jsonb_build_object(
                      'id', x.id, 'game_id', x.game_id, 'year', x.year, 'season', x.season,
                      'kind', x.kind, 'deadline', x.deadline, 'state_before', x.state_before,
                      'resolved_at', x.resolved_at, 'created_at', x.created_at)), '[]')
                    from public.phases x
                    where x.game_id = p_game and x.id is distinct from g.current_phase_id),
    'arrived_by', (select x.results from public.phases x
                   where x.game_id = p_game and x.id is distinct from g.current_phase_id
                   order by x.created_at desc limit 1)
  );
end;
$$;

revoke execute on function public.game_view(uuid) from public, anon;
grant execute on function public.game_view(uuid) to authenticated;
