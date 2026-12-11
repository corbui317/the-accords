-- An invite preview names the Game's Map, so the join screen can show its Nations.
drop function public.game_preview(text);
create function public.game_preview(p_code text)
returns table (game_id uuid, name text, host_name text, status text, nation_assignment text,
               player_seats int, members int, is_member boolean, seat_nation text, map_id text)
language sql stable security definer set search_path = '' as $$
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
    and (select auth.uid()) is not null;
$$;

revoke execute on function public.game_preview(text) from public, anon;
grant execute on function public.game_preview(text) to authenticated;
