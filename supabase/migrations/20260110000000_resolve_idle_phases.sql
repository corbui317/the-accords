-- Review fix: a Phase that nobody with a Player has anything to order in (a Winter adjustment or a
-- retreat only a Civil Disorder Nation needs) has no submission to wait for and, with a long
-- Deadline, was never offered to the resolver. Offer every open Phase of a Game in play that is
-- not paused; the Edge Function decides which are ready (Deadline passed, or every Seat with
-- something to order has submitted, or nobody with a Player has anything to order).
create or replace function public.candidate_phases() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select p.id
  from public.games g
  join public.phases p on p.id = g.current_phase_id
  where g.status = 'active' and not g.paused and p.resolved_at is null;
$$;
