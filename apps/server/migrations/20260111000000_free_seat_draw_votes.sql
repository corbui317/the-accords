-- Review fix: a Player who takes over a Nation inherited the previous Player's Draw vote. A Seat
-- only changes hands by being freed first (reassign_nation, leave_in_civil_disorder), so freeing
-- it also withdraws its vote on the open Phase.
create or replace function public.free_seat(p_seat public.seats, p_host uuid) returns void
language plpgsql security definer set search_path = '' as $$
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
