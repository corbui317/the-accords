import { adjudicateAdjustments } from './adjustments.ts';
import { advance, afterOrders } from './calendar.ts';
import { indexOf } from './map-index.ts';
import { adjudicateMovement } from './movement.ts';
import { adjudicateRetreats } from './retreats.ts';
import type { Adjudication, GameState, MapData, Order } from './types.ts';

/**
 * Resolves one Phase. Takes a Map, the state and every Order submitted for the Phase, and
 * returns the outcome of each Order together with the next state. Pure and deterministic.
 */
export function adjudicate(map: MapData, state: GameState, orders: Order[]): Adjudication {
  if (state.finished) throw new Error('The Game is finished: there is nothing to adjudicate');
  const ix = indexOf(map);
  if (state.phase === 'retreats') {
    const outcome = adjudicateRetreats(ix, state, orders);
    const nextState = advance(ix, { ...state, units: outcome.units, dislodged: [], standoffs: [] });
    return { results: { orders: outcome.results, dislodged: [], standoffs: [] }, nextState };
  }
  if (state.phase === 'adjustments') {
    const outcome = adjudicateAdjustments(ix, state, orders);
    const nextState = advance(ix, { ...state, units: outcome.units });
    return { results: { orders: outcome.results, dislodged: [], standoffs: [] }, nextState };
  }
  const outcome = adjudicateMovement(map, state, orders);
  const nextState = afterOrders(ix, {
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
