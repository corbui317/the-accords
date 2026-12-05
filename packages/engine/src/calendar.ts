import { countSupplyCenters, nationsNeedingAdjustment } from './adjustments.js';
import type { MapIndex } from './map-index.js';
import type { GameState, NationId, ProvinceId } from './types.js';

const clear = { dislodged: [], standoffs: [] };

/** After Autumn: every Supply Center with a Unit on it belongs to that Unit's Nation. */
export function updateOwnership(ix: MapIndex, state: GameState): GameState {
  const supplyCenters = { ...state.supplyCenters };
  for (const unit of state.units) {
    if (ix.province(unit.province)?.supplyCenter)
      supplyCenters[unit.province as ProvinceId] = unit.nation;
  }
  return { ...state, supplyCenters };
}

/** Marks Nations with no Supply Centers and no Units as out of the Game. */
export function eliminate(ix: MapIndex, state: GameState): GameState {
  const out = ix.map.nations
    .map((n) => n.id)
    .filter(
      (id) =>
        !state.eliminated.includes(id) &&
        countSupplyCenters(state, id) === 0 &&
        !state.units.some((u) => u.nation === id),
    );
  return out.length === 0 ? state : { ...state, eliminated: [...state.eliminated, ...out] };
}

/** The Nation holding more than half of the Map's Supply Centers, if any. */
export function soloWinner(ix: MapIndex, state: GameState): string | undefined {
  const total = ix.map.provinces.filter((p) => p.supplyCenter).length;
  return ix.map.nations.map((n) => n.id).find((id) => countSupplyCenters(state, id) * 2 > total);
}

/** The next Phase after an orders Phase has been applied to `state`. */
export function afterOrders(ix: MapIndex, state: GameState): GameState {
  if (state.dislodged.length > 0) return { ...state, phase: 'retreats' };
  return advance(ix, state);
}

/** The next Phase once all retreats (if any) are done. */
export function advance(ix: MapIndex, state: GameState): GameState {
  const settled = eliminate(ix, { ...state, ...clear });
  if (state.season === 'spring') {
    return { ...settled, season: 'autumn', phase: 'orders' };
  }
  if (state.season === 'autumn') {
    const owned = eliminate(ix, updateOwnership(ix, settled));
    const winner = soloWinner(ix, owned);
    if (winner !== undefined) return { ...owned, finished: true, winner };
    if (nationsNeedingAdjustment(ix, owned).length > 0) {
      return { ...owned, season: 'winter', phase: 'adjustments' };
    }
    return { ...owned, season: 'spring', year: state.year + 1, phase: 'orders' };
  }
  return { ...settled, season: 'spring', year: state.year + 1, phase: 'orders' };
}

/** Nations that have something to submit in the current Phase (Civil Disorder excluded). */
export function pendingNations(ix: MapIndex, state: GameState): NationId[] {
  if (state.finished) return [];
  const active = ix.map.nations
    .map((n) => n.id)
    .filter((id) => !state.eliminated.includes(id) && !state.civilDisorder.includes(id));
  switch (state.phase) {
    case 'orders':
      return active.filter((id) => state.units.some((u) => u.nation === id));
    case 'retreats':
      return active.filter((id) => state.dislodged.some((d) => d.unit.nation === id));
    case 'adjustments': {
      const needing = nationsNeedingAdjustment(ix, state);
      return active.filter((id) => needing.includes(id));
    }
  }
}
