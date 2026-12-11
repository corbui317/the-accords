import { pool } from './db.ts';
import { catalogue } from '@accords/maps/data';
import { playComputers } from './computers.ts';
import { adjudicate, pendingNations, type GameState, type Order } from '@accords/engine';

// Resolves a Phase with the rules engine when it is ready: its Deadline has passed, or every Seat
// that has something to order has submitted (also when no Seat with a Player has anything to
// order). Games that are paused or not in play are left alone. Seats with no Orders get the
// engine's defaults. resolve_phase stores the outcome under the Game lock and refuses if the
// Deadline or the Orders changed since we read them, so two callers racing resolve it once.

export type Outcome = {
  phase_id: string;
  resolved: boolean;
  reason?: string;
  next_phase_id?: string;
};

type Seat = { id: string; nation: string; kind: string; user_id: string | null };
type OrderRow = { seat_id: string; orders: Order[]; submitted: boolean };

export async function resolvePhase(phaseId: string): Promise<Outcome> {
  // Computers submit first, so a Phase never waits on them.
  // A failure here must not block resolution: the Computer then gets the engine's default Orders.
  try {
    await playComputers(phaseId);
  } catch (e) {
    console.error(`Computers could not play Phase ${phaseId}:`, e);
  }
  const skip = (reason: string): Outcome => ({ phase_id: phaseId, resolved: false, reason });
  const { rows } = await pool.query<{
    state_before: GameState;
    deadline: string;
    due: boolean;
    resolved_at: string | null;
    map_id: string;
    status: string;
    paused: boolean;
    current: boolean;
    seats: Seat[];
    orders: OrderRow[];
    orders_seen: string | null;
  }>(
    `select p.state_before, p.deadline::text, p.deadline <= now() as due, p.resolved_at,
       g.map_id, g.status, g.paused, g.current_phase_id = p.id as current,
       (select json_agg(s) from (select id, nation, kind, user_id from public.seats
          where game_id = p.game_id) s) as seats,
       (select coalesce(json_agg(o), '[]') from (select seat_id, orders, submitted
          from public.orders where phase_id = p.id) o) as orders,
       (select max(updated_at)::text from public.orders where phase_id = p.id) as orders_seen
     from public.phases p join public.games g on g.id = p.game_id
     where p.id = $1`,
    [phaseId],
  );
  const phase = rows[0];
  if (!phase) return skip('no such Phase');
  if (phase.resolved_at) return skip('already resolved');
  if (phase.status !== 'active') return skip('Game not in play');
  if (phase.paused) return skip('Game paused');
  if (!phase.current) return skip('not the current Phase');
  const map = catalogue[phase.map_id];
  if (!map) return skip('unknown Map');

  const { seats, orders: saved } = phase;
  const bySeat = new Map(saved.map((o) => [o.seat_id, o]));
  const pending = new Set(pendingNations(map, phase.state_before));
  const waiting = seats.filter((s) => s.user_id && pending.has(s.nation));
  const humansPlaying = seats.some((s) => s.user_id);
  // With nobody to wait for (only Civil Disorder Nations have anything to order) the Phase is
  // ready at once, as long as some Player is in the Game: a Game with no Players waits for its
  // Deadline instead of racing through Phases.
  const everyoneSubmitted =
    waiting.every((s) => bySeat.get(s.id)?.submitted) && (waiting.length > 0 || humansPlaying);
  if (!phase.due && !everyoneSubmitted) return skip('not ready');

  // Orders saved but not submitted still count at the Deadline. Nations without a Player or a
  // Computer (Civil Disorder) never have Orders.
  const playing = new Set(seats.filter((s) => s.user_id || s.kind === 'computer').map((s) => s.id));
  const orders = saved.filter((o) => playing.has(o.seat_id)).flatMap((o) => o.orders);
  const position = {
    ...phase.state_before,
    civilDisorder: seats.filter((s) => !s.user_id && s.kind === 'player').map((s) => s.nation),
  };
  const { results, nextState } = adjudicate(map, position, orders);

  const missed = waiting
    .filter((s) => {
      const o = bySeat.get(s.id);
      return !o || (!o.submitted && o.orders.length === 0);
    })
    .map((s) => s.id);
  const played = waiting.filter((s) => !missed.includes(s.id)).map((s) => s.id);

  const next = await pool.query<{ next: string | null }>(
    'select public.resolve_phase($1, $2, $3, $4, $5, $6, $7, $8) as next',
    [
      phaseId,
      JSON.stringify(results),
      JSON.stringify(nextState),
      played,
      missed,
      phase.deadline,
      saved.length,
      phase.orders_seen,
    ],
  );
  const nextId = next.rows[0]?.next;
  return nextId
    ? { phase_id: phaseId, resolved: true, next_phase_id: nextId }
    : skip('resolved by someone else');
}

// Every open Phase that might be ready.
export async function resolvePhases(): Promise<Outcome[]> {
  const { rows } = await pool.query<{ id: string }>('select public.candidate_phases() as id');
  const outcomes: Outcome[] = [];
  for (const { id } of rows) {
    try {
      outcomes.push(await resolvePhase(id));
    } catch (err) {
      outcomes.push({ phase_id: id, resolved: false, reason: (err as Error).message });
    }
  }
  return outcomes;
}
