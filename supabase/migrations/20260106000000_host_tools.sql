-- The game service, part 4: Host tools and Missed Orders.
--
-- Only the Host may pause and resume, extend the Deadline, and take a Nation from its Player.
-- Missed Orders are counted by resolve_phase (seats.missed_count); the app prompts the Host once a
-- Seat has missed two Phases in a row. The Host answers the prompt with reassign_nation (hand the
-- Nation to a new Player through an invite link for that Seat) or leave_in_civil_disorder.

alter table public.games add column paused_at timestamptz;

-- Codes for Nations the Host has handed over. No policies: only the functions below read it, so
-- only the Host (through seat_invites) ever sees a code.
create table public.seat_invites (
  code text primary key,
  seat_id uuid not null unique references public.seats (id) on delete cascade
);
alter table public.seat_invites enable row level security;

-- Loads an active Game for a Host action (locks it) or raises the reason it is not allowed.
create function public.host_game(p_game uuid) returns public.games
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  g public.games;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game for update;
  if not found or not public.is_game_member(p_game) then raise exception 'You are not in that Game'; end if;
  if g.host_id <> me then raise exception 'Only the Host can do that'; end if;
  if g.status <> 'active' then raise exception 'That Game is not in play'; end if;
  return g;
end;
$$;

-- Pause stops the clock: Orders are refused and no Phase resolves. Resume gives the Players back
-- the time that was left, so the Deadline moves later by as long as the pause lasted.
create function public.set_paused(p_game uuid, p_paused boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := public.host_game(p_game);
begin
  if g.paused = p_paused then return; end if;
  if p_paused then
    update public.games set paused = true, paused_at = now() where id = g.id;
  else
    update public.phases set deadline = deadline + (now() - g.paused_at)
    where id = g.current_phase_id and resolved_at is null;
    update public.games set paused = false, paused_at = null where id = g.id;
    perform public.poke_resolver(g.current_phase_id);
  end if;
end;
$$;

-- Gives the current Phase more time, counted from the old Deadline (or from now if it has passed).
create function public.extend_deadline(p_game uuid, p_minutes int) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := public.host_game(p_game);
  v_deadline timestamptz;
begin
  if p_minutes is null or p_minutes not between 1 and 20160 then
    raise exception 'Extend by 1 minute to 14 days';
  end if;
  update public.phases set deadline = greatest(deadline, now()) + make_interval(mins => p_minutes)
  where id = g.current_phase_id and resolved_at is null
  returning deadline into v_deadline;
  if v_deadline is null then raise exception 'There is no open Phase to extend'; end if;
  return v_deadline;
end;
$$;

-- The engine treats the Nations nobody plays as in Civil Disorder; keep the open Phase's position
-- in step with who holds a Seat. (resolve-phases does the same before it adjudicates.)
create function public.sync_civil_disorder(p_game uuid) returns void
language sql security definer set search_path = '' as $$
  update public.phases ph
  set state_before = jsonb_set(ph.state_before, '{civilDisorder}', coalesce(
    (select jsonb_agg(s.nation order by s.nation) from public.seats s
     where s.game_id = ph.game_id and s.user_id is null), '[]'))
  from public.games g
  where g.id = p_game and ph.id = g.current_phase_id and ph.resolved_at is null;
$$;

-- Takes a Seat from its Player: their open Orders go, they leave the Game (the Host stays), and
-- the Seat starts again with no missed Phases.
create function public.free_seat(p_seat public.seats, p_host uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_seat.user_id is not null then
    delete from public.orders o using public.phases ph, public.games g
    where o.seat_id = p_seat.id and ph.id = o.phase_id and ph.resolved_at is null and g.id = ph.game_id;
    if p_seat.user_id <> p_host then
      delete from public.game_members where game_id = p_seat.game_id and user_id = p_seat.user_id;
    end if;
  end if;
  update public.seats set user_id = null, missed_count = 0 where id = p_seat.id;
  delete from public.seat_invites where seat_id = p_seat.id;
  perform public.sync_civil_disorder(p_seat.game_id);
end;
$$;

-- Hands a Nation to a new Player: the current Player loses access and the Nation waits in Civil
-- Disorder behind a fresh invite code. Whoever opens /join/<code> takes the Seat.
create function public.reassign_nation(p_game uuid, p_nation text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := public.host_game(p_game);
  s public.seats;
  v_code text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
begin
  select * into s from public.seats where game_id = p_game and nation = p_nation for update;
  if not found then raise exception 'There is no such Nation in this Game'; end if;
  if s.kind = 'computer' then raise exception 'That Seat is a Computer'; end if;
  if s.user_id = g.host_id then raise exception 'The Host cannot give away their own Nation'; end if;
  perform public.free_seat(s, g.host_id);
  insert into public.seat_invites (code, seat_id) values (v_code, s.id);
  return v_code;
end;
$$;

-- The other answer to the prompt: the Nation goes without a Player (no invite).
create function public.leave_in_civil_disorder(p_game uuid, p_nation text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  g public.games := public.host_game(p_game);
  s public.seats;
begin
  select * into s from public.seats where game_id = p_game and nation = p_nation for update;
  if not found then raise exception 'There is no such Nation in this Game'; end if;
  if s.kind = 'computer' then raise exception 'That Seat is a Computer'; end if;
  if s.user_id = g.host_id then raise exception 'The Host cannot give away their own Nation'; end if;
  perform public.free_seat(s, g.host_id);
end;
$$;

-- An invite code is either a Game's (lobby) or a Seat's (a Nation the Host handed over).
drop function public.game_preview(text);
create function public.game_preview(p_code text)
returns table (game_id uuid, name text, host_name text, status text, nation_assignment text,
               player_seats int, members int, is_member boolean, seat_nation text)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, p.display_name, g.status, g.nation_assignment,
         (select count(*)::int from public.seats s where s.game_id = g.id and s.kind = 'player'),
         (select count(*)::int from public.game_members m where m.game_id = g.id),
         public.is_game_member(g.id),
         (select s.nation from public.seats s join public.seat_invites i on i.seat_id = s.id
          where i.code = p_code and s.game_id = g.id)
  from public.games g
  join public.profiles p on p.id = g.host_id
  where (g.invite_code = p_code or exists (
          select 1 from public.seats s join public.seat_invites i on i.seat_id = s.id
          where i.code = p_code and s.game_id = g.id))
    and (select auth.uid()) is not null;
$$;

create or replace function public.join_game(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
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

create function public.seat_invites(p_game uuid) returns table (nation text, code text)
language sql stable security definer set search_path = '' as $$
  select s.nation, i.code from public.seats s
  join public.seat_invites i on i.seat_id = s.id
  join public.games g on g.id = s.game_id
  where s.game_id = p_game and g.host_id = (select auth.uid());
$$;

revoke execute on function
  public.host_game(uuid), public.sync_civil_disorder(uuid), public.free_seat(public.seats, uuid)
from public, anon, authenticated;
revoke execute on function
  public.set_paused(uuid, boolean), public.extend_deadline(uuid, int),
  public.reassign_nation(uuid, text), public.leave_in_civil_disorder(uuid, text),
  public.game_preview(text), public.join_game(text), public.seat_invites(uuid)
from public, anon;
grant execute on function
  public.set_paused(uuid, boolean), public.extend_deadline(uuid, int),
  public.reassign_nation(uuid, text), public.leave_in_civil_disorder(uuid, text),
  public.game_preview(text), public.join_game(text), public.seat_invites(uuid)
to authenticated;
