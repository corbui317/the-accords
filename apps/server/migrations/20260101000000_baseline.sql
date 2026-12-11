-- The Accords baseline: the whole schema for plain Postgres (ADR 0012).
--
-- Row-level security is keyed on one per-request setting, `accords.player_id`, which the app server
-- sets to the signed-in Player's id inside the request's transaction (asPlayer in src/db.ts), after
-- `set local role accords_player`. The server's own connection (the database owner) bypasses
-- row-level security for its own work: accounts, secrets, resolving Phases and notifications.

set local check_function_bodies = false;

do $$
begin
  if not exists (select from pg_roles where rolname = 'accords_player') then
    create role accords_player nologin;
  end if;
end;
$$;
grant usage on schema public to accords_player;

-- The Player of the current request, or null when there is none.
create function public.current_player() returns uuid
language sql stable as $$
  select nullif(current_setting('accords.player_id', true), '')::uuid
$$;

--
-- Name: candidate_phases(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.candidate_phases() RETURNS SETOF uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p.id
  from public.games g
  join public.phases p on p.id = g.current_phase_id
  where g.status = 'active' and not g.paused and p.resolved_at is null;
$$;


--
-- Name: claim_nation(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.claim_nation(p_game uuid, p_nation text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := public.current_player();
  g public.games;
  s public.seats;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game for update;
  if not found or not public.is_game_member(p_game) then raise exception 'You are not in that Game'; end if;
  if g.status <> 'lobby' then raise exception 'That Game has already started'; end if;
  if g.nation_assignment <> 'pick' then raise exception 'Nations in this Game are dealt at random'; end if;
  select * into s from public.seats where game_id = p_game and nation = p_nation;
  if not found then raise exception 'There is no such Nation in this Game'; end if;
  if s.kind = 'computer' then raise exception 'That Seat is a Computer'; end if;
  if s.user_id = me then return; end if;
  if s.user_id is not null then raise exception 'That Nation is already taken'; end if;
  update public.seats set user_id = null where game_id = p_game and user_id = me;
  update public.seats set user_id = me where id = s.id;
end;
$$;


--
-- Name: create_game(text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.create_game(p_name text, p_settings jsonb DEFAULT '{}'::jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := public.current_player();
  v_map text := coalesce(p_settings ->> 'map_id', 'europe');
  v_nations text[];
  v_computers text[] := coalesce(
    (select array_agg(value) from jsonb_array_elements_text(coalesce(p_settings -> 'computer_nations', '[]'))),
    '{}');
  v_game uuid;
  v_nation text;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select nations into v_nations from public.map_starts where map_id = v_map;
  if v_nations is null then raise exception 'Unknown Map %', v_map; end if;
  if not (v_computers <@ v_nations) then raise exception 'Computer Seats must be Nations of the Map'; end if;
  if cardinality(v_computers) >= cardinality(v_nations) then
    raise exception 'At least one Seat must be left for a Player';
  end if;
  if coalesce(p_settings ->> 'nation_assignment', 'random') not in ('random', 'pick') then
    raise exception 'Nations are dealt at random or picked';
  end if;
  if char_length(trim(coalesce(p_name, ''))) not between 1 and 60 then
    raise exception 'A Game needs a name of 1 to 60 characters';
  end if;

  insert into public.games (host_id, name, map_id, nation_assignment, orders_minutes, retreats_minutes, adjustments_minutes)
  values (
    me, trim(p_name), v_map,
    coalesce(p_settings ->> 'nation_assignment', 'random'),
    coalesce((p_settings ->> 'orders_minutes')::int, 1440),
    coalesce((p_settings ->> 'retreats_minutes')::int, 720),
    coalesce((p_settings ->> 'adjustments_minutes')::int, 720))
  returning id into v_game;

  foreach v_nation in array v_nations loop
    insert into public.seats (game_id, nation, kind)
    values (v_game, v_nation, case when v_nation = any (v_computers) then 'computer' else 'player' end);
  end loop;
  insert into public.game_members (game_id, user_id) values (v_game, me);
  return v_game;
end;
$$;


--
-- Name: deadline_moved(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.deadline_moved() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  delete from public.notifications_sent where phase_id = new.id and kind = 'deadline_soon';
  return null;
end;
$$;


--
-- Name: extend_deadline(uuid, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.extend_deadline(p_game uuid, p_minutes integer) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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




--
-- Name: seats; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seats (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    nation text NOT NULL,
    kind text DEFAULT 'player'::text NOT NULL,
    user_id uuid,
    missed_count integer DEFAULT 0 NOT NULL,
    CONSTRAINT seats_check CHECK (((kind = 'player'::text) OR (user_id IS NULL))),
    CONSTRAINT seats_kind_check CHECK ((kind = ANY (ARRAY['player'::text, 'computer'::text])))
);


--
-- Name: free_seat(public.seats, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.free_seat(p_seat public.seats, p_host uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
end;
$$;


--
-- Name: game_preview(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.game_preview(p_code text) RETURNS TABLE(game_id uuid, name text, host_name text, status text, nation_assignment text, player_seats integer, members integer, is_member boolean, seat_nation text, map_id text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select g.id, g.name, p.display_name, g.status, g.nation_assignment,
         (select count(*)::int from public.seats s where s.game_id = g.id and s.kind = 'player'),
         (select count(*)::int from public.game_members m where m.game_id = g.id),
         public.is_game_member(g.id),
         (select s.nation from public.seats s join public.seat_invites i on i.seat_id = s.id
          where i.code = p_code and s.game_id = g.id),
         g.map_id
  from public.games g
  join public.profiles p on p.id = g.host_id
  where (g.invite_code = p_code or exists (
          select 1 from public.seats s join public.seat_invites i on i.seat_id = s.id
          where i.code = p_code and s.game_id = g.id))
    and (select public.current_player()) is not null;
$$;


--
-- Name: game_view(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.game_view(p_game uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := public.current_player();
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
    -- A row variable that found no row is a row of nulls, not null: a Game in the lobby has no Phase.
    'phase', case when ph.id is null then null else to_jsonb(ph) end,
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


--
-- Name: handle_new_account(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.handle_new_account() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, '');
  return new;
end;
$$;


--
-- Name: games; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.games (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    host_id uuid NOT NULL,
    name text NOT NULL,
    map_id text NOT NULL,
    status text DEFAULT 'lobby'::text NOT NULL,
    nation_assignment text DEFAULT 'random'::text NOT NULL,
    orders_minutes integer DEFAULT 1440 NOT NULL,
    retreats_minutes integer DEFAULT 720 NOT NULL,
    adjustments_minutes integer DEFAULT 720 NOT NULL,
    paused boolean DEFAULT false NOT NULL,
    invite_code text DEFAULT substr(replace((gen_random_uuid())::text, '-'::text, ''::text), 1, 12) NOT NULL,
    current_phase_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paused_at timestamp with time zone,
    CONSTRAINT games_adjustments_minutes_check CHECK (((adjustments_minutes >= 5) AND (adjustments_minutes <= 20160))),
    CONSTRAINT games_name_check CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60))),
    CONSTRAINT games_nation_assignment_check CHECK ((nation_assignment = ANY (ARRAY['random'::text, 'pick'::text]))),
    CONSTRAINT games_orders_minutes_check CHECK (((orders_minutes >= 5) AND (orders_minutes <= 20160))),
    CONSTRAINT games_retreats_minutes_check CHECK (((retreats_minutes >= 5) AND (retreats_minutes <= 20160))),
    CONSTRAINT games_status_check CHECK ((status = ANY (ARRAY['lobby'::text, 'active'::text, 'finished'::text])))
);


--
-- Name: host_game(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.host_game(p_game uuid) RETURNS public.games
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  me uuid := public.current_player();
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


--
-- Name: is_game_member(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.is_game_member(p_game uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.game_members where game_id = p_game and user_id = (select public.current_player())
  );
$$;


--
-- Name: join_game(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.join_game(p_code text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: leave_in_civil_disorder(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.leave_in_civil_disorder(p_game uuid, p_nation text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: notification_candidates(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.notification_candidates() RETURNS TABLE(kind text, phase_id uuid, game_id uuid, game_name text, seat_id uuid, nation text, user_id uuid, phase_kind text, season text, year integer, deadline timestamp with time zone, state_before jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: orders_submitted(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.orders_submitted() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.submitted then perform public.poke_resolver(new.phase_id); end if;
  return null;
end;
$$;


--
-- Name: orders_target(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.orders_target(p_user uuid, p_phase uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  ph public.phases;
  g public.games;
  v_seat uuid;
begin
  select * into ph from public.phases where id = p_phase;
  if not found then raise exception 'No such Phase'; end if;
  select * into g from public.games where id = ph.game_id for update;
  select id into v_seat from public.seats where game_id = g.id and user_id = p_user;
  if v_seat is null then raise exception 'You do not hold a Seat in that Game'; end if;
  if g.status <> 'active' then raise exception 'That Game is not in play'; end if;
  if g.current_phase_id is distinct from ph.id or ph.resolved_at is not null then
    raise exception 'That Phase is over';
  end if;
  if g.paused then raise exception 'The Game is paused'; end if;
  if now() >= ph.deadline then raise exception 'The Deadline has passed'; end if;
  return v_seat;
end;
$$;


--
-- Name: owns_seat(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.owns_seat(p_seat uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.seats where id = p_seat and user_id = (select public.current_player()));
$$;


--
-- Name: phase_opened(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.phase_opened() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.resolved_at is null then perform public.poke_notifier(); end if;
  return null;
end;
$$;


--
-- Name: phase_resolved_in_my_game(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.phase_resolved_in_my_game(p_phase uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.phases p
    where p.id = p_phase and p.resolved_at is not null and public.is_game_member(p.game_id)
  );
$$;


--
-- Name: phase_submissions(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.phase_submissions(p_phase uuid) RETURNS TABLE(seat_id uuid, submitted boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id, coalesce(o.submitted, false)
  from public.phases ph
  join public.seats s on s.game_id = ph.game_id and s.user_id is not null
  left join public.orders o on o.phase_id = ph.id and o.seat_id = s.id
  where ph.id = p_phase and public.is_game_member(ph.game_id);
$$;


--
-- Name: poke_notifier(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.poke_notifier() RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select pg_notify('send_notifications', '');
$$;


--
-- Name: poke_resolver(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.poke_resolver(p_phase uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select pg_notify('resolve_phase', coalesce(p_phase::text, ''));
$$;


--
-- Name: reassign_nation(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.reassign_nation(p_game uuid, p_nation text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: remove_push_subscription(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.remove_push_subscription(p_endpoint text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  delete from public.push_subscriptions
  where endpoint = p_endpoint and user_id = (select public.current_player());
$$;


--
-- Name: resolve_phase(uuid, jsonb, jsonb, uuid[], uuid[], timestamp with time zone, integer, timestamp with time zone); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.resolve_phase(p_phase uuid, p_results jsonb, p_next_state jsonb, p_played uuid[], p_missed uuid[], p_deadline timestamp with time zone, p_orders_count integer, p_orders_seen timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: save_orders(uuid, uuid, jsonb, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_orders(p_user uuid, p_phase uuid, p_orders jsonb, p_submitted boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_seat uuid := public.orders_target(p_user, p_phase);
begin
  insert into public.orders (phase_id, seat_id, orders, submitted)
  values (p_phase, v_seat, p_orders, p_submitted)
  on conflict (phase_id, seat_id)
  do update set orders = excluded.orders, submitted = excluded.submitted, updated_at = now();
end;
$$;


--
-- Name: save_push_subscription(text, text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select public.current_player()) is null then raise exception 'Sign in first'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values ((select public.current_player()), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end;
$$;


--
-- Name: seat_invites(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.seat_invites(p_game uuid) RETURNS TABLE(nation text, code text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.nation, i.code from public.seats s
  join public.seat_invites i on i.seat_id = s.id
  join public.games g on g.id = s.game_id
  where s.game_id = p_game and g.host_id = (select public.current_player());
$$;


--
-- Name: set_paused(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_paused(p_game uuid, p_paused boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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


--
-- Name: set_submitted(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.set_submitted(p_phase uuid, p_submitted boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_seat uuid;
begin
  if public.current_player() is null then raise exception 'Sign in first'; end if;
  v_seat := public.orders_target(public.current_player(), p_phase);
  insert into public.orders (phase_id, seat_id, orders, submitted)
  values (p_phase, v_seat, '[]', p_submitted)
  on conflict (phase_id, seat_id)
  do update set submitted = excluded.submitted, updated_at = now();
end;
$$;


--
-- Name: shares_game(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.shares_game(p_user uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1
    from public.game_members mine
    join public.game_members theirs using (game_id)
    where mine.user_id = (select public.current_player()) and theirs.user_id = p_user
  );
$$;


--
-- Name: start_game(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.start_game(p_game uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
  from public.seats where game_id = p_game and user_id is null;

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


--
-- Name: sync_civil_disorder(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sync_civil_disorder(p_game uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  update public.phases ph
  set state_before = jsonb_set(ph.state_before, '{civilDisorder}', coalesce(
    (select jsonb_agg(s.nation order by s.nation) from public.seats s
     where s.game_id = ph.game_id and s.user_id is null), '[]'))
  from public.games g
  where g.id = p_game and ph.id = g.current_phase_id and ph.resolved_at is null;
$$;


--
-- Name: username_is_fixed(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.username_is_fixed() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.username <> old.username then
    raise exception 'A username cannot be changed';
  end if;
  return new;
end;
$$;


--
-- Name: vote_draw(uuid, boolean); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.vote_draw(p_game uuid, p_agree boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

  v_ended := exists (
      select 1 from public.seats x
      where x.game_id = g.id and x.user_id is not null
        and not (coalesce(ph.state_before -> 'eliminated', '[]'::jsonb) ? x.nation))
    and not exists (
      select 1 from public.seats x
      where x.game_id = g.id and x.user_id is not null
        and not (coalesce(ph.state_before -> 'eliminated', '[]'::jsonb) ? x.nation)
        and not exists (select 1 from public.draw_votes v
                        where v.phase_id = ph.id and v.seat_id = x.id and v.agree));
  if v_ended then
    update public.phases set resolved_at = now() where id = ph.id;
    update public.games set status = 'finished' where id = g.id;
  end if;
  return v_ended;
end;
$$;


--
-- Name: accounts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    username text NOT NULL,
    password_hash text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    totp_secret text,
    totp_last_step bigint,
    is_operator boolean DEFAULT false NOT NULL,
    must_change_password boolean DEFAULT false NOT NULL,
    session_version integer DEFAULT 0 NOT NULL,
    google_sub text,
    CONSTRAINT accounts_username_check CHECK ((username ~ '^[a-z0-9_]{3,20}$'::text))
);


--
-- Name: draw_votes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.draw_votes (
    phase_id uuid NOT NULL,
    seat_id uuid NOT NULL,
    game_id uuid NOT NULL,
    agree boolean NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: game_members; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.game_members (
    game_id uuid NOT NULL,
    user_id uuid NOT NULL,
    joined_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: map_starts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.map_starts (
    map_id text NOT NULL,
    nations text[] NOT NULL,
    state jsonb NOT NULL
);


--
-- Name: notifications_sent; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications_sent (
    phase_id uuid NOT NULL,
    seat_id uuid NOT NULL,
    kind text NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT notifications_sent_kind_check CHECK ((kind = ANY (ARRAY['new_phase'::text, 'deadline_soon'::text])))
);


--
-- Name: orders; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.orders (
    phase_id uuid NOT NULL,
    seat_id uuid NOT NULL,
    orders jsonb DEFAULT '[]'::jsonb NOT NULL,
    submitted boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: phases; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.phases (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    game_id uuid NOT NULL,
    year integer NOT NULL,
    season text NOT NULL,
    kind text NOT NULL,
    deadline timestamp with time zone NOT NULL,
    state_before jsonb NOT NULL,
    results jsonb,
    resolved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT phases_kind_check CHECK ((kind = ANY (ARRAY['orders'::text, 'retreats'::text, 'adjustments'::text]))),
    CONSTRAINT phases_season_check CHECK ((season = ANY (ARRAY['spring'::text, 'autumn'::text, 'winter'::text])))
);


--
-- Name: profiles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.profiles (
    id uuid NOT NULL,
    display_name text DEFAULT ''::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT profiles_display_name_check CHECK ((char_length(display_name) <= 40))
);


--
-- Name: push_deliveries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_deliveries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    phase_id uuid,
    kind text NOT NULL,
    endpoint text NOT NULL,
    payload jsonb NOT NULL,
    status text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT push_deliveries_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'gone'::text, 'failed'::text, 'fake'::text])))
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT push_subscriptions_auth_check CHECK ((char_length(auth) < 100)),
    CONSTRAINT push_subscriptions_endpoint_check CHECK (((endpoint ~ '^https://[^/]+\.[^/]+/'::text) AND (char_length(endpoint) < 2048))),
    CONSTRAINT push_subscriptions_p256dh_check CHECK ((char_length(p256dh) < 200))
);


--
-- Name: seat_invites; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.seat_invites (
    code text NOT NULL,
    seat_id uuid NOT NULL
);


--
-- Name: server_secrets; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.server_secrets (
    name text NOT NULL,
    value text NOT NULL
);


--
-- Name: service_config; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.service_config (
    key text NOT NULL,
    value text NOT NULL
);


--
-- Name: accounts accounts_google_sub_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_google_sub_key UNIQUE (google_sub);


--
-- Name: accounts accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_pkey PRIMARY KEY (id);


--
-- Name: accounts accounts_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.accounts
    ADD CONSTRAINT accounts_username_key UNIQUE (username);


--
-- Name: draw_votes draw_votes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draw_votes
    ADD CONSTRAINT draw_votes_pkey PRIMARY KEY (phase_id, seat_id);


--
-- Name: game_members game_members_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_members
    ADD CONSTRAINT game_members_pkey PRIMARY KEY (game_id, user_id);


--
-- Name: games games_invite_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_invite_code_key UNIQUE (invite_code);


--
-- Name: games games_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_pkey PRIMARY KEY (id);


--
-- Name: map_starts map_starts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.map_starts
    ADD CONSTRAINT map_starts_pkey PRIMARY KEY (map_id);


--
-- Name: notifications_sent notifications_sent_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications_sent
    ADD CONSTRAINT notifications_sent_pkey PRIMARY KEY (phase_id, seat_id, kind);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (phase_id, seat_id);


--
-- Name: phases phases_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phases
    ADD CONSTRAINT phases_pkey PRIMARY KEY (id);


--
-- Name: profiles profiles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_pkey PRIMARY KEY (id);


--
-- Name: push_deliveries push_deliveries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_deliveries
    ADD CONSTRAINT push_deliveries_pkey PRIMARY KEY (id);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: seat_invites seat_invites_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_invites
    ADD CONSTRAINT seat_invites_pkey PRIMARY KEY (code);


--
-- Name: seat_invites seat_invites_seat_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_invites
    ADD CONSTRAINT seat_invites_seat_id_key UNIQUE (seat_id);


--
-- Name: seats seats_game_id_nation_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_game_id_nation_key UNIQUE (game_id, nation);


--
-- Name: seats seats_game_id_user_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_game_id_user_id_key UNIQUE (game_id, user_id);


--
-- Name: seats seats_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_pkey PRIMARY KEY (id);


--
-- Name: server_secrets server_secrets_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.server_secrets
    ADD CONSTRAINT server_secrets_pkey PRIMARY KEY (name);


--
-- Name: service_config service_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.service_config
    ADD CONSTRAINT service_config_pkey PRIMARY KEY (key);


--
-- Name: accounts_one_operator; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX accounts_one_operator ON public.accounts USING btree (is_operator) WHERE is_operator;


--
-- Name: phases_game_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX phases_game_idx ON public.phases USING btree (game_id);


--
-- Name: push_deliveries_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_deliveries_user_idx ON public.push_deliveries USING btree (user_id, created_at);


--
-- Name: push_subscriptions_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_subscriptions_user_idx ON public.push_subscriptions USING btree (user_id);


--
-- Name: phases deadline_moved; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER deadline_moved AFTER UPDATE OF deadline ON public.phases FOR EACH ROW WHEN ((old.deadline IS DISTINCT FROM new.deadline)) EXECUTE FUNCTION public.deadline_moved();


--
-- Name: orders orders_submitted; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER orders_submitted AFTER INSERT OR UPDATE OF submitted ON public.orders FOR EACH ROW EXECUTE FUNCTION public.orders_submitted();


--
-- Name: phases phase_opened; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER phase_opened AFTER INSERT ON public.phases FOR EACH ROW EXECUTE FUNCTION public.phase_opened();


--
-- Name: accounts username_is_fixed; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER on_account_created AFTER INSERT ON public.accounts FOR EACH ROW EXECUTE FUNCTION public.handle_new_account();


CREATE TRIGGER username_is_fixed BEFORE UPDATE OF username ON public.accounts FOR EACH ROW EXECUTE FUNCTION public.username_is_fixed();


--
-- Name: draw_votes draw_votes_game_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draw_votes
    ADD CONSTRAINT draw_votes_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;


--
-- Name: draw_votes draw_votes_phase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draw_votes
    ADD CONSTRAINT draw_votes_phase_id_fkey FOREIGN KEY (phase_id) REFERENCES public.phases(id) ON DELETE CASCADE;


--
-- Name: draw_votes draw_votes_seat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.draw_votes
    ADD CONSTRAINT draw_votes_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id) ON DELETE CASCADE;


--
-- Name: game_members game_members_game_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_members
    ADD CONSTRAINT game_members_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;


--
-- Name: game_members game_members_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.game_members
    ADD CONSTRAINT game_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id);


--
-- Name: games games_current_phase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_current_phase_id_fkey FOREIGN KEY (current_phase_id) REFERENCES public.phases(id);


--
-- Name: games games_host_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_host_id_fkey FOREIGN KEY (host_id) REFERENCES public.profiles(id);


--
-- Name: games games_map_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.games
    ADD CONSTRAINT games_map_id_fkey FOREIGN KEY (map_id) REFERENCES public.map_starts(map_id);


--
-- Name: notifications_sent notifications_sent_phase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications_sent
    ADD CONSTRAINT notifications_sent_phase_id_fkey FOREIGN KEY (phase_id) REFERENCES public.phases(id) ON DELETE CASCADE;


--
-- Name: notifications_sent notifications_sent_seat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications_sent
    ADD CONSTRAINT notifications_sent_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id) ON DELETE CASCADE;


--
-- Name: orders orders_phase_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_phase_id_fkey FOREIGN KEY (phase_id) REFERENCES public.phases(id) ON DELETE CASCADE;


--
-- Name: orders orders_seat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id) ON DELETE CASCADE;


--
-- Name: phases phases_game_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.phases
    ADD CONSTRAINT phases_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;


--
-- Name: profiles profiles_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.profiles
    ADD CONSTRAINT profiles_id_fkey FOREIGN KEY (id) REFERENCES public.accounts(id) ON DELETE CASCADE;


--
-- Name: push_subscriptions push_subscriptions_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;


--
-- Name: seat_invites seat_invites_seat_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seat_invites
    ADD CONSTRAINT seat_invites_seat_id_fkey FOREIGN KEY (seat_id) REFERENCES public.seats(id) ON DELETE CASCADE;


--
-- Name: seats seats_game_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_game_id_fkey FOREIGN KEY (game_id) REFERENCES public.games(id) ON DELETE CASCADE;


--
-- Name: seats seats_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.seats
    ADD CONSTRAINT seats_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.profiles(id);


--
-- Name: orders a Seat reads its own Orders, everyone reads resolved Phases; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "a Seat reads its own Orders, everyone reads resolved Phases" ON public.orders FOR SELECT TO accords_player USING ((public.owns_seat(seat_id) OR public.phase_resolved_in_my_game(phase_id)));


--
-- Name: accounts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles co-members read profiles; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "co-members read profiles" ON public.profiles FOR SELECT TO accords_player USING (public.shares_game(id));


--
-- Name: draw_votes; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.draw_votes ENABLE ROW LEVEL SECURITY;

--
-- Name: game_members; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.game_members ENABLE ROW LEVEL SECURITY;

--
-- Name: games; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;

--
-- Name: map_starts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.map_starts ENABLE ROW LEVEL SECURITY;

--
-- Name: draw_votes members read the Draw votes; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "members read the Draw votes" ON public.draw_votes FOR SELECT TO accords_player USING (public.is_game_member(game_id));


--
-- Name: phases members read the Phases; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "members read the Phases" ON public.phases FOR SELECT TO accords_player USING (public.is_game_member(game_id));


--
-- Name: seats members read the Seats; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "members read the Seats" ON public.seats FOR SELECT TO accords_player USING (public.is_game_member(game_id));


--
-- Name: game_members members read the members; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "members read the members" ON public.game_members FOR SELECT TO accords_player USING (public.is_game_member(game_id));


--
-- Name: games members read their Games; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "members read their Games" ON public.games FOR SELECT TO accords_player USING (public.is_game_member(id));


--
-- Name: notifications_sent; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.notifications_sent ENABLE ROW LEVEL SECURITY;

--
-- Name: orders; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles own profile is editable; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own profile is editable" ON public.profiles FOR UPDATE TO accords_player USING ((id = ( SELECT public.current_player() AS current_player))) WITH CHECK ((id = ( SELECT public.current_player() AS current_player)));


--
-- Name: profiles own profile is readable; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own profile is readable" ON public.profiles FOR SELECT TO accords_player USING ((id = ( SELECT public.current_player() AS current_player)));


--
-- Name: push_subscriptions own subscriptions; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "own subscriptions" ON public.push_subscriptions FOR SELECT USING ((user_id = ( SELECT public.current_player() AS current_player)));


--
-- Name: phases; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.phases ENABLE ROW LEVEL SECURITY;

--
-- Name: profiles; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

--
-- Name: push_deliveries; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_deliveries ENABLE ROW LEVEL SECURITY;

--
-- Name: push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: seat_invites; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.seat_invites ENABLE ROW LEVEL SECURITY;

--
-- Name: seats; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.seats ENABLE ROW LEVEL SECURITY;

--
-- Name: server_secrets; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.server_secrets ENABLE ROW LEVEL SECURITY;

--
-- Name: service_config; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.service_config ENABLE ROW LEVEL SECURITY;


insert into public.map_starts (map_id, nations, state) values ('europe', array['england', 'france', 'germany', 'italy', 'austria', 'russia', 'turkey'], '{"year":1901,"season":"spring","phase":"orders","units":[{"nation":"england","type":"fleet","province":"lon"},{"nation":"england","type":"fleet","province":"edi"},{"nation":"england","type":"army","province":"lvp"},{"nation":"france","type":"fleet","province":"bre"},{"nation":"france","type":"army","province":"par"},{"nation":"france","type":"army","province":"mar"},{"nation":"germany","type":"fleet","province":"kie"},{"nation":"germany","type":"army","province":"ber"},{"nation":"germany","type":"army","province":"mun"},{"nation":"italy","type":"fleet","province":"nap"},{"nation":"italy","type":"army","province":"rom"},{"nation":"italy","type":"army","province":"ven"},{"nation":"austria","type":"fleet","province":"tri"},{"nation":"austria","type":"army","province":"vie"},{"nation":"austria","type":"army","province":"bud"},{"nation":"russia","type":"fleet","province":"stp","coast":"sc"},{"nation":"russia","type":"fleet","province":"sev"},{"nation":"russia","type":"army","province":"mos"},{"nation":"russia","type":"army","province":"war"},{"nation":"turkey","type":"fleet","province":"ank"},{"nation":"turkey","type":"army","province":"con"},{"nation":"turkey","type":"army","province":"smy"}],"supplyCenters":{"bud":"austria","mos":"russia","mun":"germany","par":"france","vie":"austria","war":"russia","ank":"turkey","ber":"germany","bre":"france","con":"turkey","edi":"england","kie":"germany","lvp":"england","lon":"england","mar":"france","nap":"italy","rom":"italy","sev":"russia","smy":"turkey","stp":"russia","tri":"austria","ven":"italy"},"dislodged":[],"standoffs":[],"eliminated":[],"civilDisorder":[],"finished":false}'::jsonb);

-- Players reach tables through row-level security (a table with no policy for an operation refuses it)
-- and functions only where granted below.
grant all on all tables in schema public to accords_player;
revoke all on public.accounts, public.server_secrets from accords_player;
-- Tables later migrations make are reached the same way (row-level security decides).
alter default privileges in schema public grant all on tables to accords_player;

REVOKE ALL ON FUNCTION public.candidate_phases() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.claim_nation(p_game uuid, p_nation text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_game(p_name text, p_settings jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.deadline_moved() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.extend_deadline(p_game uuid, p_minutes integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.free_seat(p_seat public.seats, p_host uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.game_preview(p_code text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.game_view(p_game uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_account() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.host_game(p_game uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_game_member(p_game uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.join_game(p_code text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.leave_in_civil_disorder(p_game uuid, p_nation text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.notification_candidates() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.orders_submitted() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.orders_target(p_user uuid, p_phase uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.owns_seat(p_seat uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.phase_opened() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.phase_resolved_in_my_game(p_phase uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.phase_submissions(p_phase uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.poke_notifier() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.poke_resolver(p_phase uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reassign_nation(p_game uuid, p_nation text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.remove_push_subscription(p_endpoint text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.resolve_phase(p_phase uuid, p_results jsonb, p_next_state jsonb, p_played uuid[], p_missed uuid[], p_deadline timestamp with time zone, p_orders_count integer, p_orders_seen timestamp with time zone) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_orders(p_user uuid, p_phase uuid, p_orders jsonb, p_submitted boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.seat_invites(p_game uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_paused(p_game uuid, p_paused boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_submitted(p_phase uuid, p_submitted boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.shares_game(p_user uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.start_game(p_game uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.sync_civil_disorder(p_game uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.username_is_fixed() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vote_draw(p_game uuid, p_agree boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.claim_nation(p_game uuid, p_nation text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.create_game(p_name text, p_settings jsonb) TO accords_player;
GRANT EXECUTE ON FUNCTION public.extend_deadline(p_game uuid, p_minutes integer) TO accords_player;
GRANT EXECUTE ON FUNCTION public.game_preview(p_code text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.game_view(p_game uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.is_game_member(p_game uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.join_game(p_code text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.leave_in_civil_disorder(p_game uuid, p_nation text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.owns_seat(p_seat uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.phase_resolved_in_my_game(p_phase uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.phase_submissions(p_phase uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.reassign_nation(p_game uuid, p_nation text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.remove_push_subscription(p_endpoint text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text) TO accords_player;
GRANT EXECUTE ON FUNCTION public.seat_invites(p_game uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.set_paused(p_game uuid, p_paused boolean) TO accords_player;
GRANT EXECUTE ON FUNCTION public.set_submitted(p_phase uuid, p_submitted boolean) TO accords_player;
GRANT EXECUTE ON FUNCTION public.shares_game(p_user uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.start_game(p_game uuid) TO accords_player;
GRANT EXECUTE ON FUNCTION public.vote_draw(p_game uuid, p_agree boolean) TO accords_player;
