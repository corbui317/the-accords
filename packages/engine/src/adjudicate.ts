import { advance } from './calendar.js';
import { adjudicateMovement } from './movement.js';
import type { Adjudication, GameState, MapData, Order } from './types.js';

/**
 * Resolves one Phase. Takes a Map, the state and every Order submitted for the Phase, and
 * returns the outcome of each Order together with the next state. Pure and deterministic.
 */
export function adjudicate(map: MapData, state: GameState, orders: Order[]): Adjudication {
  if (state.finished) throw new Error('The Game is finished: there is nothing to adjudicate');
  if (state.phase !== 'orders') throw new Error(`The ${state.phase} Phase is not supported yet`);
  const outcome = adjudicateMovement(map, state, orders);
  const nextState = advance({
    ...state,
    units: outcome.units,
    dislodged: outcome.dislodged,
    standoffs: outcome.standoffs,
  });
  return {
    results: {
      orders: outcome.results,
      dislodged: outcome.dislodgedResults,
      standoffs: outcome.standoffs,
    },
    nextState,
  };
}
