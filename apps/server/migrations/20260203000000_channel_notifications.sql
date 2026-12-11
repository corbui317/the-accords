-- Notifications for new messages: a Seat can mute a Channel (no push, unread still counts), and
-- channel_notices remembers the last push per Channel and Seat, so there is at most one every few
-- minutes. Both belong to the Seat, so a Nation's next Player inherits them like read markers.

create table public.channel_mutes (
  channel_id uuid not null references public.channels(id) on delete cascade,
  seat_id uuid not null references public.seats(id) on delete cascade,
  primary key (channel_id, seat_id)
);

create table public.channel_notices (
  channel_id uuid not null references public.channels(id) on delete cascade,
  seat_id uuid not null references public.seats(id) on delete cascade,
  -- The last message (by seq) the Seat was told about, and when.
  last_seq bigint not null,
  notified_at timestamptz not null,
  primary key (channel_id, seat_id)
);

alter table public.channel_mutes enable row level security;
alter table public.channel_notices enable row level security;

-- Mutes or unmutes the Channel for the Player's Seat. Unmuting does not bring back a push for what
-- was said while it was muted.
create function public.set_channel_muted(p_channel uuid, p_muted boolean) returns void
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
  if p_muted then
    insert into public.channel_mutes (channel_id, seat_id) values (p_channel, v_seat)
    on conflict do nothing;
  else
    delete from public.channel_mutes where channel_id = p_channel and seat_id = v_seat;
    insert into public.channel_notices (channel_id, seat_id, last_seq, notified_at)
    select p_channel, v_seat, coalesce(max(seq), 0), 'epoch' from public.messages where channel_id = p_channel
    on conflict (channel_id, seat_id) do update
      set last_seq = greatest(public.channel_notices.last_seq, excluded.last_seq);
  end if;
end;
$$;

-- The Channels in a Game that the Player's Seat has muted.
create function public.muted_channels(p_game uuid) returns setof uuid
language sql stable security definer set search_path to '' as $$
  select mu.channel_id
  from public.channel_mutes mu
  join public.seats s on s.id = mu.seat_id
  where s.game_id = p_game and s.user_id = (select public.current_player());
$$;

-- Wakes the notifier when a message is sent.
create function public.poke_notifier_for_message() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  perform public.poke_notifier();
  return null;
end;
$$;
create trigger poke_notifier_for_message after insert on public.messages
  for each statement execute function public.poke_notifier_for_message();

-- The pushes owed for messages: per Channel and Seat with a Player, the messages from other Nations
-- that the Seat has neither read nor been told about, unless the Channel is muted, the Player has
-- notifications on, and nothing was sent for this Channel and Seat in the last 5 minutes.
create function public.message_notification_candidates()
returns table(
  channel_id uuid, kind text, name text, nations text[], game_id uuid, game_name text, map_id text,
  seat_id uuid, nation text, user_id uuid, unread integer, last_seq bigint, last_sender text,
  prev_seq bigint, prev_at timestamptz
)
language sql stable security definer set search_path to '' as $$
  select c.id, c.kind, c.name,
         array(select cm2.nation from public.channel_members cm2 where cm2.channel_id = c.id order by cm2.nation),
         g.id, g.name, g.map_id, s.id, s.nation, s.user_id,
         count(*)::int, max(m.seq), (array_agg(m.sender order by m.seq desc))[1],
         cn.last_seq, cn.notified_at
  from public.seats s
  join public.games g on g.id = s.game_id and g.status = 'active'
  join public.channel_members cm on cm.nation = s.nation
  join public.channels c on c.id = cm.channel_id and c.game_id = s.game_id
  join public.messages m on m.channel_id = c.id and m.sender <> s.nation
  left join public.channel_reads r on r.channel_id = c.id and r.seat_id = s.id
  left join public.channel_notices cn on cn.channel_id = c.id and cn.seat_id = s.id
  where s.user_id is not null
    and exists (select 1 from public.push_subscriptions ps where ps.user_id = s.user_id)
    and not exists (select 1 from public.channel_mutes mu where mu.channel_id = c.id and mu.seat_id = s.id)
    and (cn.notified_at is null or cn.notified_at <= now() - interval '5 minutes')
    and m.seq > greatest(coalesce(r.last_seq, 0), coalesce(cn.last_seq, 0))
    and m.created_at > now() - interval '1 hour'
  group by c.id, g.id, s.id, cn.last_seq, cn.notified_at;
$$;

revoke all on function public.set_channel_muted(uuid, boolean) from public;
revoke all on function public.muted_channels(uuid) from public;
revoke all on function public.poke_notifier_for_message() from public;
revoke all on function public.message_notification_candidates() from public;
grant execute on function public.set_channel_muted(uuid, boolean) to accords_player;
grant execute on function public.muted_channels(uuid) to accords_player;
