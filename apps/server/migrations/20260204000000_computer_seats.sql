-- Computer Seats play: a Computer's Nation is not in Civil Disorder, the server submits its Orders
-- when a Phase opens (play_computer), the Host can hand a Nation to a Computer and back to a Player,
-- and Computers vote on a Draw only after every Nation with a Player has said yes.

-- Nations with no controller are those whose Seat is a Player's with nobody in it.
create or replace function public.sync_civil_disorder(p_game uuid) returns void
language sql security definer set search_path to '' as $$
  update public.phases ph
  set state_before = jsonb_set(ph.state_before, '{civilDisorder}', coalesce(
    (select jsonb_agg(s.nation order by s.nation) from public.seats s
     where s.game_id = ph.game_id and s.user_id is null and s.kind = 'player'), '[]'))
  from public.games g
  where g.id = p_game and ph.id = g.current_phase_id and ph.resolved_at is null;
$$;

create or replace function public.start_game(p_game uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
  g public.games;
  v_state jsonb;
  v_phase uuid;
  v_disorder jsonb;
  m record;
  v_seat uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game for update;
  if not found or not public.is_game_member(p_game) then raise exception 'You are not in that Game'; end if;
  if g.host_id <> me then raise exception 'Only the Host can start the Game'; end if;
  if g.status <> 'lobby' then raise exception 'That Game has already started'; end if;

  for m in
    select gm.user_id from public.game_members gm
    where gm.game_id = p_game
      and not exists (select 1 from public.seats s where s.game_id = p_game and s.user_id = gm.user_id)
    order by random()
  loop
    select id into v_seat from public.seats
    where game_id = p_game and kind = 'player' and user_id is null
    order by random() limit 1;
    update public.seats set user_id = m.user_id where id = v_seat;
  end loop;

  select coalesce(jsonb_agg(nation order by nation), '[]') into v_disorder
  from public.seats where game_id = p_game and user_id is null and kind = 'player';

  select jsonb_set(state, '{civilDisorder}', v_disorder) into v_state
  from public.map_starts where map_id = g.map_id;

  insert into public.phases (game_id, year, season, kind, deadline, state_before)
  values (p_game, (v_state ->> 'year')::int, v_state ->> 'season', v_state ->> 'phase',
          now() + make_interval(mins => g.orders_minutes), v_state)
  returning id into v_phase;

  update public.games set status = 'active', current_phase_id = v_phase where id = p_game;
  return v_phase;
end;
$$;

-- A new Phase in a Game with Computer Seats asks the server to resolve it, which first has the
-- Computers submit their Orders (a Game without Computers is left to its Deadline and Players).
create or replace function public.phase_opened() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.resolved_at is null then
    perform public.poke_notifier();
    if exists (select 1 from public.seats where game_id = new.game_id and kind = 'computer') then
      perform public.poke_resolver(new.id);
    end if;
  end if;
  return null;
end;
$$;

-- The server stores a Computer's Orders, submitted. Never callable by Players.
create function public.play_computer(p_phase uuid, p_seat uuid, p_orders jsonb) returns void
language plpgsql security definer set search_path to '' as $$
declare
  g public.games;
  ph public.phases;
begin
  select * into ph from public.phases where id = p_phase;
  if not found then raise exception 'No such Phase'; end if;
  select * into g from public.games where id = ph.game_id for update;
  if not exists (select 1 from public.seats where id = p_seat and game_id = g.id and kind = 'computer') then
    raise exception 'That Seat is not a Computer';
  end if;
  if g.status <> 'active' or g.paused or g.current_phase_id is distinct from ph.id
     or ph.resolved_at is not null then
    return;
  end if;
  -- Once submitted, a Computer's Orders stand: rewriting them would only wake the resolver again.
  insert into public.orders (phase_id, seat_id, orders, submitted)
  values (p_phase, p_seat, p_orders, true)
  on conflict (phase_id, seat_id)
  do update set orders = excluded.orders, submitted = true, updated_at = now()
  where not public.orders.submitted;
end;
$$;

-- Computers' votes follow the Players': yes only when every Nation still in the Game that has a
-- Player has voted yes, and no vote at all until some Player has voted. So a Computer never blocks
-- or forces a Draw alone.
create function public.sync_computer_votes(p_game uuid) returns void
language plpgsql security definer set search_path to '' as $$
declare
  g public.games;
  ph public.phases;
  v_out jsonb;
  v_yes boolean;
begin
  select * into g from public.games where id = p_game;
  select * into ph from public.phases where id = g.current_phase_id;
  if ph.id is null or ph.resolved_at is not null then return; end if;
  v_out := coalesce(ph.state_before -> 'eliminated', '[]'::jsonb);
  if not exists (select 1 from public.draw_votes v join public.seats x on x.id = v.seat_id
                 where v.phase_id = ph.id and x.user_id is not null) then
    delete from public.draw_votes v using public.seats x
    where v.phase_id = ph.id and x.id = v.seat_id and x.kind = 'computer';
    return;
  end if;
  v_yes := not exists (
    select 1 from public.seats x
    where x.game_id = g.id and x.user_id is not null and not (v_out ? x.nation)
      and not exists (select 1 from public.draw_votes v
                      where v.phase_id = ph.id and v.seat_id = x.id and v.agree));
  insert into public.draw_votes (phase_id, seat_id, game_id, agree)
  select ph.id, x.id, g.id, v_yes from public.seats x
  where x.game_id = g.id and x.kind = 'computer' and not (v_out ? x.nation)
  on conflict (phase_id, seat_id) do update set agree = excluded.agree, updated_at = now();
end;
$$;

-- Brings the Computers' votes up to date and ends the Game in a Draw if every Nation with a Player
-- has voted yes. Called whenever the votes or who holds the Seats change. Returns whether it ended.
create function public.settle_draw(p_game uuid) returns boolean
language plpgsql security definer set search_path to '' as $$
declare
  g public.games;
  ph public.phases;
  v_out jsonb;
  v_ended boolean;
begin
  perform public.sync_computer_votes(p_game);
  select * into g from public.games where id = p_game;
  if g.status <> 'active' then return false; end if;
  select * into ph from public.phases where id = g.current_phase_id;
  if ph.id is null or ph.resolved_at is not null then return false; end if;
  v_out := coalesce(ph.state_before -> 'eliminated', '[]'::jsonb);
  v_ended := exists (
      select 1 from public.seats x
      where x.game_id = g.id and x.user_id is not null and not (v_out ? x.nation))
    and not exists (
      select 1 from public.seats x
      where x.game_id = g.id and x.user_id is not null and not (v_out ? x.nation)
        and not exists (select 1 from public.draw_votes v
                        where v.phase_id = ph.id and v.seat_id = x.id and v.agree));
  if v_ended then
    update public.phases set resolved_at = now() where id = ph.id;
    update public.games set status = 'finished' where id = g.id;
  end if;
  return v_ended;
end;
$$;

create or replace function public.vote_draw(p_game uuid, p_agree boolean) returns boolean
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
  g public.games;
  ph public.phases;
  s public.seats;
  v_ended boolean;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game for update;
  if not found or not public.is_game_member(p_game) then raise exception 'You are not in that Game'; end if;
  select * into s from public.seats where game_id = p_game and user_id = me;
  if not found then raise exception 'You do not hold a Seat in that Game'; end if;
  if g.status <> 'active' then raise exception 'That Game is not in play'; end if;
  if g.paused then raise exception 'The Game is paused'; end if;
  select * into ph from public.phases where id = g.current_phase_id;
  if ph.resolved_at is not null then raise exception 'That Phase is over'; end if;
  if coalesce(ph.state_before -> 'eliminated', '[]'::jsonb) ? s.nation then
    raise exception 'Your Nation is out of the Game';
  end if;

  insert into public.draw_votes (phase_id, seat_id, game_id, agree)
  values (ph.id, s.id, g.id, p_agree)
  on conflict (phase_id, seat_id) do update set agree = excluded.agree, updated_at = now();
  v_ended := public.settle_draw(g.id);
  return v_ended;
end;
$$;

-- The Host hands a Nation (not their own) to a Computer: its Player's Orders and Draw vote go, and
-- the server has the Computer submit for the open Phase at once.
create function public.hand_to_computer(p_game uuid, p_nation text) returns void
language plpgsql security definer set search_path to '' as $$
declare
  g public.games := public.host_game(p_game);
  s public.seats;
begin
  select * into s from public.seats where game_id = p_game and nation = p_nation for update;
  if not found then raise exception 'There is no such Nation in this Game'; end if;
  if s.kind = 'computer' then raise exception 'That Seat is already a Computer'; end if;
  if s.user_id = g.host_id then raise exception 'The Host cannot give away their own Nation'; end if;
  perform public.free_seat(s, g.host_id);
  update public.seats set kind = 'computer' where id = s.id;
  perform public.sync_civil_disorder(p_game);
  perform public.settle_draw(p_game);
  perform public.poke_resolver(g.current_phase_id);
end;
$$;

-- The Host hands a Computer's Nation to a new Player: like reassign_nation, it returns the invite
-- code, and the Nation is in Civil Disorder until the Player takes it.
create function public.hand_to_player(p_game uuid, p_nation text) returns text
language plpgsql security definer set search_path to '' as $$
declare
  g public.games := public.host_game(p_game);
  s public.seats;
  v_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  select * into s from public.seats where game_id = p_game and nation = p_nation for update;
  if not found then raise exception 'There is no such Nation in this Game'; end if;
  if s.kind <> 'computer' then raise exception 'That Seat is not a Computer'; end if;
  delete from public.orders o using public.phases ph
  where o.seat_id = s.id and ph.id = o.phase_id and ph.resolved_at is null;
  delete from public.draw_votes v using public.phases ph
  where v.seat_id = s.id and ph.id = v.phase_id and ph.resolved_at is null;
  update public.seats set kind = 'player', user_id = null, missed_count = 0 where id = s.id;
  insert into public.seat_invites (code, seat_id) values (v_code, s.id);
  perform public.sync_civil_disorder(p_game);
  perform public.settle_draw(p_game);
  perform public.poke_resolver(g.current_phase_id);
  return v_code;
end;
$$;

-- free_seat and the Seat-invite part of join_game also change who has a Player, so they settle the
-- Draw too (the baseline versions, plus that call).
create or replace function public.join_game(p_code text) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
  g public.games;
  s public.seats;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where invite_code = p_code for update;
  if not found then
    -- A Seat invite: take over that Nation.
    select s2.* into s from public.seats s2 join public.seat_invites i on i.seat_id = s2.id
    where i.code = p_code for update of s2;
    if not found then raise exception 'That invite link is not valid'; end if;
    select * into g from public.games where id = s.game_id for update;
    if g.status <> 'active' then raise exception 'That Game is not in play'; end if;
    if exists (select 1 from public.seats where game_id = g.id and user_id = me) then
      raise exception 'You already hold a Nation in that Game';
    end if;
    insert into public.game_members (game_id, user_id) values (g.id, me) on conflict do nothing;
    update public.seats set user_id = me, missed_count = 0 where id = s.id;
    delete from public.seat_invites where seat_id = s.id;
    perform public.sync_civil_disorder(g.id);
    perform public.settle_draw(g.id);
    return g.id;
  end if;
  if exists (select 1 from public.game_members where game_id = g.id and user_id = me) then
    return g.id;
  end if;
  if g.status <> 'lobby' then raise exception 'That Game has already started'; end if;
  if (select count(*) from public.game_members where game_id = g.id)
     >= (select count(*) from public.seats where game_id = g.id and kind = 'player') then
    raise exception 'That Game is full';
  end if;
  insert into public.game_members (game_id, user_id) values (g.id, me);
  return g.id;
end;
$$;

create or replace function public.free_seat(p_seat public.seats, p_host uuid) returns void
language plpgsql security definer set search_path to '' as $$
begin
  if p_seat.user_id is not null then
    delete from public.orders o using public.phases ph, public.games g
    where o.seat_id = p_seat.id and ph.id = o.phase_id and ph.resolved_at is null and g.id = ph.game_id;
    if p_seat.user_id <> p_host then
      delete from public.game_members where game_id = p_seat.game_id and user_id = p_seat.user_id;
    end if;
  end if;
  delete from public.draw_votes v using public.phases ph
  where v.seat_id = p_seat.id and ph.id = v.phase_id and ph.resolved_at is null;
  update public.seats set user_id = null, missed_count = 0 where id = p_seat.id;
  delete from public.seat_invites where seat_id = p_seat.id;
  perform public.sync_civil_disorder(p_seat.game_id);
  perform public.settle_draw(p_seat.game_id);
end;
$$;

revoke all on function public.play_computer(uuid, uuid, jsonb) from public;
revoke all on function public.sync_computer_votes(uuid) from public;
revoke all on function public.settle_draw(uuid) from public;
revoke all on function public.hand_to_computer(uuid, text) from public;
revoke all on function public.hand_to_player(uuid, text) from public;
grant execute on function public.hand_to_computer(uuid, text) to accords_player;
grant execute on function public.hand_to_player(uuid, text) to accords_player;

-- Games already in play with Computer Seats had them in Civil Disorder.
select public.sync_civil_disorder(id) from public.games where status = 'active';
