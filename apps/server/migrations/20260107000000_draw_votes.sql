-- The game service, part 5: Draws.
--
-- Any Nation still in the Game can propose a Draw by voting yes; each Nation then votes yes or
-- no. The Game ends in a Draw the moment every Nation still in it that has a Player has voted
-- yes (Civil Disorder and Computer Seats cannot vote). Votes belong to one Phase, so a new Phase
-- starts with none: a Draw must be agreed again each time.
-- Ending the Game stops every Deadline: the Game is 'finished' (the resolver only looks at
-- active Games) and the open Phase is closed with no results, like a Solo Victory's last Phase.

create table public.draw_votes (
  phase_id uuid not null references public.phases (id) on delete cascade,
  seat_id uuid not null references public.seats (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  agree boolean not null,
  updated_at timestamptz not null default now(),
  primary key (phase_id, seat_id)
);
alter table public.draw_votes enable row level security;
create policy "members read the Draw votes" on public.draw_votes
  for select to authenticated using (public.is_game_member(game_id));

create function public.vote_draw(p_game uuid, p_agree boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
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

revoke execute on function public.vote_draw(uuid, boolean) from public, anon;
grant execute on function public.vote_draw(uuid, boolean) to authenticated;
