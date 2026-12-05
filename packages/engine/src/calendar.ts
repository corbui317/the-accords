import type { GameState } from './types.js';

const clear = { dislodged: [], standoffs: [] };

/** The next Phase after an orders Phase has been applied to `state`. */
export function afterOrders(state: GameState): GameState {
  if (state.dislodged.length > 0) return { ...state, phase: 'retreats' };
  return advance(state);
}

/** The next orders Phase once all retreats (if any) are done. */
export function advance(state: GameState): GameState {
  if (state.season === 'spring') {
    return { ...state, season: 'autumn', phase: 'orders', ...clear };
  }
  return { ...state, season: 'spring', year: state.year + 1, phase: 'orders', ...clear };
}
