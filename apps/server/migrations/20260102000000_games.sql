-- The game service, part 1: Games, Seats, Phases and the operations to create, join, claim and start.
--
-- Pattern (see apps/web/README.md, "The game service"):
--  * Tables have row-level security with read policies only. Nobody writes a table directly.
--  * Every state change is a `security definer` function that checks `auth.uid()` and the rules,
--    and raises an exception with a plain-English message when the request is not allowed.
--  * The browser calls the functions through apps/web/src/game-service.ts.

-- The starting position of each Map, copied from the rules engine's `initialState`. A test
-- (apps/web/test/map-starts.test.ts) fails if this table ever differs from the engine, so a Map
-- change needs a new migration that replaces the row.
create table public.map_starts (
  map_id text primary key,
  nations text[] not null,
  state jsonb not null
);
alter table public.map_starts enable row level security;
-- No policies: only the game service functions read it.

insert into public.map_starts (map_id, nations, state) values ('europe', array['england', 'france', 'germany', 'italy', 'austria', 'russia', 'turkey'], '{"year":1901,"season":"spring","phase":"orders","units":[{"nation":"england","type":"fleet","province":"lon"},{"nation":"england","type":"fleet","province":"edi"},{"nation":"england","type":"army","province":"lvp"},{"nation":"france","type":"fleet","province":"bre"},{"nation":"france","type":"army","province":"par"},{"nation":"france","type":"army","province":"mar"},{"nation":"germany","type":"fleet","province":"kie"},{"nation":"germany","type":"army","province":"ber"},{"nation":"germany","type":"army","province":"mun"},{"nation":"italy","type":"fleet","province":"nap"},{"nation":"italy","type":"army","province":"rom"},{"nation":"italy","type":"army","province":"ven"},{"nation":"austria","type":"fleet","province":"tri"},{"nation":"austria","type":"army","province":"vie"},{"nation":"austria","type":"army","province":"bud"},{"nation":"russia","type":"fleet","province":"stp","coast":"sc"},{"nation":"russia","type":"fleet","province":"sev"},{"nation":"russia","type":"army","province":"mos"},{"nation":"russia","type":"army","province":"war"},{"nation":"turkey","type":"fleet","province":"ank"},{"nation":"turkey","type":"army","province":"con"},{"nation":"turkey","type":"army","province":"smy"}],"supplyCenters":{"bud":"austria","mos":"russia","mun":"germany","par":"france","vie":"austria","war":"russia","ank":"turkey","ber":"germany","bre":"france","con":"turkey","edi":"england","kie":"germany","lvp":"england","lon":"england","mar":"france","nap":"italy","rom":"italy","sev":"russia","smy":"turkey","stp":"russia","tri":"austria","ven":"italy"},"dislodged":[],"standoffs":[],"eliminated":[],"civilDisorder":[],"finished":false}'::jsonb);


create table public.games (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references public.profiles (id),
  name text not null check (char_length(name) between 1 and 60),
  map_id text not null references public.map_starts (map_id),
  status text not null default 'lobby' check (status in ('lobby', 'active', 'finished')),
  -- Game Settings
  nation_assignment text not null default 'random' check (nation_assignment in ('random', 'pick')),
  orders_minutes int not null default 1440 check (orders_minutes between 5 and 20160),
  retreats_minutes int not null default 720 check (retreats_minutes between 5 and 20160),
  adjustments_minutes int not null default 720 check (adjustments_minutes between 5 and 20160),
  paused boolean not null default false,
  invite_code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  current_phase_id uuid,
  created_at timestamptz not null default now()
);

-- A member is a Player who has joined the Game (the Host included). Being a member is what lets
-- you read the Game. A member holds a Seat once Nations are dealt or claimed.
create table public.game_members (
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references public.profiles (id),
  joined_at timestamptz not null default now(),
  primary key (game_id, user_id)
);

create table public.seats (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  nation text not null,
  kind text not null default 'player' check (kind in ('player', 'computer')),
  user_id uuid references public.profiles (id),
  missed_count int not null default 0,
  unique (game_id, nation),
  unique (game_id, user_id),
  check (kind = 'player' or user_id is null)
);

create table public.phases (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  year int not null,
  season text not null check (season in ('spring', 'autumn')),
  kind text not null check (kind in ('orders', 'retreats', 'adjustments')),
  deadline timestamptz not null,
  state_before jsonb not null,
  results jsonb,
  resolved_at timestamptz
);
create index phases_game_idx on public.phases (game_id);

alter table public.games add foreign key (current_phase_id) references public.phases (id);

alter table public.games enable row level security;
alter table public.game_members enable row level security;
alter table public.seats enable row level security;
alter table public.phases enable row level security;

create function public.is_game_member(p_game uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.game_members where game_id = p_game and user_id = (select auth.uid())
  );
$$;

create function public.shares_game(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.game_members mine
    join public.game_members theirs using (game_id)
    where mine.user_id = (select auth.uid()) and theirs.user_id = p_user
  );
$$;

create policy "members read their Games" on public.games
  for select to authenticated using (public.is_game_member(id));
create policy "members read the members" on public.game_members
  for select to authenticated using (public.is_game_member(game_id));
create policy "members read the Seats" on public.seats
  for select to authenticated using (public.is_game_member(game_id));
create policy "members read the Phases" on public.phases
  for select to authenticated using (public.is_game_member(game_id));
-- Players see the names of the people they share a Game with.
create policy "co-members read profiles" on public.profiles
  for select to authenticated using (public.shares_game(id));

-- The creator of a Game: validates the Game Settings, makes the Host the first member and one
-- empty Seat per Nation (Computer Seats for the ones the Host marked).
-- p_settings: { map_id?, nation_assignment?, orders_minutes?, retreats_minutes?,
--               adjustments_minutes?, computer_nations?: text[] }
create function public.create_game(p_name text, p_settings jsonb default '{}')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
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

-- What a person with an invite link may see before joining.
create function public.game_preview(p_code text)
returns table (game_id uuid, name text, host_name text, status text, nation_assignment text,
               player_seats int, members int, is_member boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.name, p.display_name, g.status, g.nation_assignment,
         (select count(*)::int from public.seats s where s.game_id = g.id and s.kind = 'player'),
         (select count(*)::int from public.game_members m where m.game_id = g.id),
         public.is_game_member(g.id)
  from public.games g
  join public.profiles p on p.id = g.host_id
  where g.invite_code = p_code and (select auth.uid()) is not null;
$$;

create function public.join_game(p_code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  g public.games;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where invite_code = p_code for update;
  if not found then raise exception 'That invite link is not valid'; end if;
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

-- Pick-your-Nation Games: a member claims a free Nation (or moves their claim to another).
create function public.claim_nation(p_game uuid, p_nation text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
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

-- The Host starts the Game. Members without a Seat are dealt the free Nations at random (the
-- whole table in random Games). Seats still empty, and Computer Seats, go into Civil Disorder.
-- The first Phase stores the Map's starting position.
create function public.start_game(p_game uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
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

-- Only signed-in Players call the service.
revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.create_game(text, jsonb), public.game_preview(text), public.join_game(text),
  public.claim_nation(uuid, text), public.start_game(uuid)
to authenticated;
-- The RLS helpers are used inside policies, which run as the caller.
grant execute on function public.is_game_member(uuid), public.shares_game(uuid) to authenticated;
