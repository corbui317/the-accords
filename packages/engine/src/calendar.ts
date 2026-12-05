import type { GameState } from './types.js';

/** The state after an orders or retreat Phase has been applied, ready for the next Phase. */
export function advance(state: GameState): GameState {
  if (state.season === 'spring') {
    return { ...state, season: 'autumn', phase: 'orders', dislodged: [], standoffs: [] };
  }
  return {
    ...state,
    season: 'spring',
    year: state.year + 1,
    phase: 'orders',
    dislodged: [],
    standoffs: [],
  };
}
