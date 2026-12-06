-- Review fix: notifications_sent is keyed on (Phase, Seat, kind), so after the Host extended a
-- Deadline (or resumed a paused Game, which moves it) Players who had already had their
-- 'deadline_soon' reminder never got one for the new Deadline. Moving a Phase's Deadline now
-- clears that Phase's reminders; notification_candidates() still only offers one inside the
-- reminder window, so Players are told again only when the new Deadline is near.
create function public.deadline_moved() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.notifications_sent where phase_id = new.id and kind = 'deadline_soon';
  return null;
end;
$$;
create trigger deadline_moved after update of deadline on public.phases
  for each row when (old.deadline is distinct from new.deadline)
  execute function public.deadline_moved();
revoke execute on function public.deadline_moved() from public, anon, authenticated;
