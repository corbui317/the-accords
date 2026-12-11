-- Channels: private conversations among a fixed set of Nations (kind 'private' for two, 'group' for
-- more, 'public' for all). Membership is by Nation, not by Player, so a Nation's new Player reads
-- everything its Channels ever held and the old one loses it (a Player reads a Channel while their
-- Seat controls a member Nation). Messages are written only by send_message.

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  kind text not null check (kind in ('public', 'private', 'group')),
  created_at timestamptz not null default now()
);
create index channels_game_idx on public.channels (game_id);
-- One public Channel per Game.
create unique index channels_one_public on public.channels (game_id) where kind = 'public';

create table public.channel_members (
  channel_id uuid not null references public.channels(id) on delete cascade,
  nation text not null,
  primary key (channel_id, nation)
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  -- Increases in the order messages were sent in a Game, so a client asks for "after the last I saw".
  seq bigint generated always as identity,
  channel_id uuid not null references public.channels(id) on delete cascade,
  game_id uuid not null references public.games(id) on delete cascade,
  sender text not null,
  phase_id uuid not null references public.phases(id),
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index messages_game_seq_idx on public.messages (game_id, seq);
create index messages_channel_idx on public.messages (channel_id);

-- Whether the signed-in Player's Seat controls a member Nation of the Channel.
create function public.can_read_channel(p_channel uuid) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (
    select 1
    from public.channels c
    join public.channel_members cm on cm.channel_id = c.id
    join public.seats s on s.game_id = c.game_id and s.nation = cm.nation
    where c.id = p_channel and s.user_id = (select public.current_player())
  );
$$;

alter table public.channels enable row level security;
alter table public.channel_members enable row level security;
alter table public.messages enable row level security;

create policy "members read their Channels" on public.channels
  for select to accords_player using (public.can_read_channel(id));
create policy "members read their Channels' members" on public.channel_members
  for select to accords_player using (public.can_read_channel(channel_id));
create policy "members read their Channels' messages" on public.messages
  for select to accords_player using (public.can_read_channel(channel_id));

-- The public Channel of a Game, made when it starts, with every Nation in it.
create function public.open_public_channel() returns trigger
language plpgsql security definer set search_path to '' as $$
declare
  v_channel uuid;
begin
  insert into public.channels (game_id, kind) values (new.id, 'public')
  on conflict do nothing returning id into v_channel;
  if v_channel is not null then
    insert into public.channel_members (channel_id, nation)
    select v_channel, nation from public.seats where game_id = new.id;
  end if;
  return new;
end;
$$;
create trigger open_public_channel after update of status on public.games
  for each row when (old.status = 'lobby' and new.status = 'active')
  execute function public.open_public_channel();

-- Games already in play get their public Channel.
insert into public.channels (game_id, kind)
select id, 'public' from public.games where status <> 'lobby';
insert into public.channel_members (channel_id, nation)
select c.id, s.nation from public.channels c join public.seats s on s.game_id = c.game_id;

-- Sends a message as the Player's own Nation, in a Channel they are in (p_channel) or in the private
-- Channel with another Nation (p_to), which the first message creates. Records the current Phase.
-- Returns the Channel.
create function public.send_message(
  p_game uuid, p_body text, p_channel uuid default null, p_to text default null
) returns uuid
language plpgsql security definer set search_path to '' as $$
declare
  me uuid := public.current_player();
  g public.games;
  v_seat public.seats;
  v_channel uuid;
  v_body text := btrim(p_body);
begin
  if me is null then raise exception 'Sign in first'; end if;
  select * into g from public.games where id = p_game;
  if not found or not public.is_game_member(p_game) then raise exception 'You are not in that Game'; end if;
  select * into v_seat from public.seats where game_id = p_game and user_id = me;
  if not found then raise exception 'You do not hold a Seat in that Game'; end if;
  if g.status <> 'active' then raise exception 'That Game is not in play'; end if;
  if (p_channel is null) = (p_to is null) then raise exception 'Choose a Channel or a Nation to write to'; end if;
  if v_body is null or v_body = '' then raise exception 'Write something first'; end if;
  if char_length(v_body) > 2000 then raise exception 'A message can be at most 2000 characters'; end if;
  -- One sender at a time per Game, so seq follows the order messages become visible.
  perform pg_advisory_xact_lock(hashtextextended(p_game::text, 0));

  if p_channel is not null then
    select c.id into v_channel from public.channels c
    join public.channel_members cm on cm.channel_id = c.id and cm.nation = v_seat.nation
    where c.id = p_channel and c.game_id = p_game;
    if v_channel is null then raise exception 'You are not in that Channel'; end if;
  else
    if p_to = v_seat.nation then raise exception 'You cannot write to yourself'; end if;
    if not exists (select 1 from public.seats where game_id = p_game and nation = p_to) then
      raise exception 'There is no such Nation in this Game';
    end if;
    select c.id into v_channel from public.channels c
    where c.game_id = p_game and c.kind = 'private'
      and exists (select 1 from public.channel_members where channel_id = c.id and nation = v_seat.nation)
      and exists (select 1 from public.channel_members where channel_id = c.id and nation = p_to);
    if v_channel is null then
      insert into public.channels (game_id, kind) values (p_game, 'private') returning id into v_channel;
      insert into public.channel_members (channel_id, nation) values (v_channel, v_seat.nation), (v_channel, p_to);
    end if;
  end if;

  insert into public.messages (channel_id, game_id, sender, phase_id, body)
  values (v_channel, p_game, v_seat.nation, g.current_phase_id, v_body);
  return v_channel;
end;
$$;

-- The messages the Player can read in a Game after the given seq (0 for all of them), oldest first.
-- Row-level security keeps out Channels they are not in.
create function public.channel_messages(p_game uuid, p_after bigint default 0)
returns setof public.messages
language sql stable security invoker as $$
  select * from public.messages where game_id = p_game and seq > p_after order by seq;
$$;

revoke all on function public.can_read_channel(uuid) from public;
revoke all on function public.open_public_channel() from public;
revoke all on function public.send_message(uuid, text, uuid, text) from public;
revoke all on function public.channel_messages(uuid, bigint) from public;
grant execute on function public.can_read_channel(uuid) to accords_player;
grant execute on function public.send_message(uuid, text, uuid, text) to accords_player;
grant execute on function public.channel_messages(uuid, bigint) to accords_player;
