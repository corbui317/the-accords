-- Group Channels (a fixed set of Nations, made by one of them) and what each Seat has read.
-- Read markers belong to the Seat, so a Nation's next Player starts from where the last one left off.

alter table public.channels add column name text check (char_length(name) between 1 and 60);

create table public.channel_reads (
  channel_id uuid not null references public.channels(id) on delete cascade,
  seat_id uuid not null references public.seats(id) on delete cascade,
  -- The last message (by seq) the Seat has read in the Channel.
  last_seq bigint not null,
  primary key (channel_id, seat_id)
);
alter table public.channel_reads enable row level security;

-- Makes a group Channel with the Player's own Nation and the given others (at least two), optionally
-- named. Returns the Channel.
create function public.create_group_channel(p_game uuid, p_nations text[], p_name text default null)
returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
  g public.games;
  v_seat public.seats;
  v_others text[];
  v_name text := nullif(btrim(p_name), '');
  v_channel uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game;
  if not found or not public.is_game_member(p_game) then raise exception 'You are not in that Game'; end if;
  select * into v_seat from public.seats where game_id = p_game and user_id = me;
  if not found then raise exception 'You do not hold a Seat in that Game'; end if;
  if g.status <> 'active' then raise exception 'That Game is not in play'; end if;
  if v_name is not null and char_length(v_name) > 60 then
    raise exception 'A Channel name can be at most 60 characters';
  end if;
  select coalesce(array_agg(distinct n), '{}') into v_others
  from unnest(coalesce(p_nations, '{}')) n where n <> v_seat.nation;
  if cardinality(v_others) < 2 then raise exception 'A group needs you and at least two other Nations'; end if;
  if exists (
    select 1 from unnest(v_others) n
    where not exists (select 1 from public.seats where game_id = p_game and nation = n)
  ) then
    raise exception 'There is no such Nation in this Game';
  end if;
  insert into public.channels (game_id, kind, name) values (p_game, 'group', v_name) returning id into v_channel;
  insert into public.channel_members (channel_id, nation)
  select v_channel, n from unnest(v_others || v_seat.nation) n;
  return v_channel;
end;
$$;

-- Marks the Channel read by the Player's Seat up to the last message (by seq) the Player has been
-- shown, though never past the Channel's newest. Never moves backwards.
create function public.mark_channel_read(p_channel uuid, p_upto bigint) returns void
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
  v_seat uuid;
begin
  if me is null then raise exception 'Sign in first'; end if;
  select s.id into v_seat
  from public.channels c
  join public.seats s on s.game_id = c.game_id and s.user_id = me
  join public.channel_members cm on cm.channel_id = c.id and cm.nation = s.nation
  where c.id = p_channel;
  if v_seat is null then raise exception 'You are not in that Channel'; end if;
  insert into public.channel_reads (channel_id, seat_id, last_seq)
  select p_channel, v_seat, least(coalesce(p_upto, 0), coalesce(max(seq), 0)) from public.messages where channel_id = p_channel
  on conflict (channel_id, seat_id) do update
    set last_seq = greatest(public.channel_reads.last_seq, excluded.last_seq);
end;
$$;

-- Messages from other Nations that the Player's Seats have not read, per Channel (those with any).
create function public.unread_counts()
returns table(game_id uuid, channel_id uuid, unread integer)
language sql stable security definer set search_path to '' as $$
  select c.game_id, c.id, count(*)::int
  from public.seats s
  join public.channel_members cm on cm.nation = s.nation
  join public.channels c on c.id = cm.channel_id and c.game_id = s.game_id
  join public.messages m on m.channel_id = c.id and m.sender <> s.nation
  left join public.channel_reads r on r.channel_id = c.id and r.seat_id = s.id
  where s.user_id = (select public.current_player()) and m.seq > coalesce(r.last_seq, 0)
  group by c.game_id, c.id;
$$;

-- The same for one Game.
create function public.channel_unread(p_game uuid)
returns table(channel_id uuid, unread integer)
language sql stable security definer set search_path to '' as $$
  select u.channel_id, u.unread from public.unread_counts() u where u.game_id = p_game;
$$;

-- The same added up per Game, for the Games list.
create function public.game_unread()
returns table(game_id uuid, unread integer)
language sql stable security definer set search_path to '' as $$
  select u.game_id, sum(u.unread)::int from public.unread_counts() u group by u.game_id;
$$;

revoke all on function public.create_group_channel(uuid, text[], text) from public;
revoke all on function public.mark_channel_read(uuid, bigint) from public;
revoke all on function public.unread_counts() from public;
revoke all on function public.channel_unread(uuid) from public;
revoke all on function public.game_unread() from public;
grant execute on function public.create_group_channel(uuid, text[], text) to accords_player;
grant execute on function public.mark_channel_read(uuid, bigint) to accords_player;
grant execute on function public.channel_unread(uuid) to accords_player;
grant execute on function public.game_unread() to accords_player;
