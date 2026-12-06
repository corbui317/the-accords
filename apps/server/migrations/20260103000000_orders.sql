-- The game service, part 2: Orders.
--
-- Secrecy lives here, in row-level security: a Seat reads only its own Orders while the Phase is
-- unresolved; once the Phase is resolved, every member of the Game reads all of them.
-- Everyone in the Game can see WHO has submitted (phase_submissions), never what.
--
-- Saving Orders needs the rules engine, so it goes through the `save-orders` Edge Function,
-- which checks every Order against the engine's legalOrders and then calls save_orders with the
-- service role. save_orders is not callable by Players, so nothing skips the check.

create table public.orders (
  phase_id uuid not null references public.phases (id) on delete cascade,
  seat_id uuid not null references public.seats (id) on delete cascade,
  orders jsonb not null default '[]',
  submitted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (phase_id, seat_id)
);
alter table public.orders enable row level security;

create function public.owns_seat(p_seat uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.seats where id = p_seat and user_id = (select auth.uid()));
$$;

create function public.phase_resolved_in_my_game(p_phase uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.phases p
    where p.id = p_phase and p.resolved_at is not null and public.is_game_member(p.game_id)
  );
$$;

create policy "a Seat reads its own Orders, everyone reads resolved Phases" on public.orders
  for select to authenticated
  using (public.owns_seat(seat_id) or public.phase_resolved_in_my_game(phase_id));

-- Loads and checks the Seat and Phase an Order change is for. Locks the Game row.
create function public.orders_target(p_user uuid, p_phase uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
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

-- Called only by the save-orders Edge Function, after the engine has accepted the Orders.
create function public.save_orders(p_user uuid, p_phase uuid, p_orders jsonb, p_submitted boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_seat uuid := public.orders_target(p_user, p_phase);
begin
  insert into public.orders (phase_id, seat_id, orders, submitted)
  values (p_phase, v_seat, p_orders, p_submitted)
  on conflict (phase_id, seat_id)
  do update set orders = excluded.orders, submitted = excluded.submitted, updated_at = now();
end;
$$;

-- Mark the Orders as submitted (ready for the Phase to end early) or take that back.
create function public.set_submitted(p_phase uuid, p_submitted boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_seat uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  v_seat := public.orders_target(auth.uid(), p_phase);
  insert into public.orders (phase_id, seat_id, orders, submitted)
  values (p_phase, v_seat, '[]', p_submitted)
  on conflict (phase_id, seat_id)
  do update set submitted = excluded.submitted, updated_at = now();
end;
$$;

-- Who has submitted, never what. One row per Player Seat with a Player in it.
create function public.phase_submissions(p_phase uuid)
returns table (seat_id uuid, submitted boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, coalesce(o.submitted, false)
  from public.phases ph
  join public.seats s on s.game_id = ph.game_id and s.user_id is not null
  left join public.orders o on o.phase_id = ph.id and o.seat_id = s.id
  where ph.id = p_phase and public.is_game_member(ph.game_id);
$$;

revoke execute on function
  public.save_orders(uuid, uuid, jsonb, boolean), public.orders_target(uuid, uuid),
  public.set_submitted(uuid, boolean), public.phase_submissions(uuid),
  public.owns_seat(uuid), public.phase_resolved_in_my_game(uuid)
from public, anon, authenticated;
grant execute on function public.save_orders(uuid, uuid, jsonb, boolean) to service_role;
grant execute on function
  public.set_submitted(uuid, boolean), public.phase_submissions(uuid),
  public.owns_seat(uuid), public.phase_resolved_in_my_game(uuid)
to authenticated;
