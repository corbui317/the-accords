import { nationsNeedingAdjustment } from './adjustments.js';
import type { MapIndex } from './map-index.js';
import type { GameState, ProvinceId } from './types.js';

const clear = { dislodged: [], standoffs: [] };

/** After Autumn: every Supply Center with a Unit on it belongs to that Unit's Nation. */
export function updateOwnership(ix: MapIndex, state: GameState): GameState {
  const centers = { ...state.centers };
  for (const unit of state.units) {
    if (ix.province(unit.province)?.supplyCenter)
      centers[unit.province as ProvinceId] = unit.nation;
  }
  return { ...state, centers };
}

/** The next Phase after an orders Phase has been applied to `state`. */
export function afterOrders(ix: MapIndex, state: GameState): GameState {
  if (state.dislodged.length > 0) return { ...state, phase: 'retreats' };
  return advance(ix, state);
}

/** The next Phase once all retreats (if any) are done. */
export function advance(ix: MapIndex, state: GameState): GameState {
  const settled = { ...state, ...clear };
  if (state.season === 'spring') {
    return { ...settled, season: 'autumn', phase: 'orders' };
  }
  if (state.season === 'autumn') {
    const owned = updateOwnership(ix, settled);
    if (nationsNeedingAdjustment(ix, owned).length > 0) {
      return { ...owned, season: 'winter', phase: 'adjustments' };
    }
    return { ...owned, season: 'spring', year: state.year + 1, phase: 'orders' };
  }
  return { ...settled, season: 'spring', year: state.year + 1, phase: 'orders' };
}
