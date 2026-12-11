import { createHash } from 'node:crypto';
import { catalogue } from '@accords/maps/data';
import { computerOrders, pendingNations, type GameState } from '@accords/engine';
import { pool } from './db.ts';

// Computer Seats play when a Phase opens (ADR 0003): the server asks the rule-only Computer player
// for each Computer Nation that has something to order and stores the Orders as submitted.

/**
 * What the Computer is shown: the board any Player can see, and nothing else. It is built field by
 * field from the Phase's state, never passed through whole, so Orders (secret) and Channels could
 * not reach the Computer even if the stored state grew a field for them. Nations whose Seat is a
 * Player's with nobody in it are in Civil Disorder; Computer Nations are not.
 */
export function visibleState(state: GameState, civilDisorder: string[]): GameState {
  return {
    year: state.year,
    season: state.season,
    phase: state.phase,
    units: state.units,
    supplyCenters: state.supplyCenters,
    dislodged: state.dislodged,
    standoffs: state.standoffs,
    eliminated: state.eliminated,
    civilDisorder,
    finished: state.finished,
  };
}

// The same seed for a whole Game; the Computer mixes in the Phase and Nation itself.
export function gameSeed(gameId: string): number {
  return createHash('sha256').update(gameId).digest().readUInt32BE(0);
}

type PhaseInfo = {
  game_id: string;
  map_id: string;
  state_before: GameState;
  seats: { id: string; nation: string; kind: string; user_id: string | null }[];
  submitted: string[];
};

// Submits Orders for every Computer Nation of the Phase that has some to give and has not
// submitted yet. A no-op for a Phase that is over, paused, or has no Computer. Returns how many.
export async function playComputers(phaseId: string): Promise<number> {
  const { rows } = await pool.query<PhaseInfo>(
    `select p.game_id, g.map_id, p.state_before,
       (select json_agg(s) from (select id, nation, kind, user_id from public.seats
          where game_id = p.game_id) s) as seats,
       (select coalesce(json_agg(o.seat_id), '[]') from public.orders o
          where o.phase_id = p.id and o.submitted) as submitted
     from public.phases p join public.games g on g.id = p.game_id
     where p.id = $1 and p.resolved_at is null and g.status = 'active' and not g.paused
       and g.current_phase_id = p.id`,
    [phaseId],
  );
  const phase = rows[0];
  const map = phase && catalogue[phase.map_id];
  if (!phase || !map) return 0;
  const computers = phase.seats.filter((s) => s.kind === 'computer');
  if (computers.length === 0) return 0;
  const state = visibleState(
    phase.state_before,
    phase.seats.filter((s) => s.kind === 'player' && !s.user_id).map((s) => s.nation),
  );
  const pending = new Set(pendingNations(map, state));
  const seed = gameSeed(phase.game_id);
  let played = 0;
  for (const seat of computers) {
    if (!pending.has(seat.nation) || phase.submitted.includes(seat.id)) continue;
    const orders = computerOrders(map, state, seat.nation, seed);
    await pool.query('select public.play_computer($1, $2, $3)', [
      phaseId,
      seat.id,
      JSON.stringify(orders),
    ]);
    played++;
  }
  return played;
}
