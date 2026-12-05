import { indexOf, type MapIndex } from './map-index.js';
import { canReach, checkOrder } from './order-check.js';
import type { GameState, MapData, Order, ProvinceId, Unit, UnitRef } from './types.js';

function refOf(unit: Unit): UnitRef {
  const ref: UnitRef = { type: unit.type, province: unit.province };
  if (unit.coast !== undefined) ref.coast = unit.coast;
  return ref;
}

/** The Provinces a Unit could move into by itself (without a Convoy). */
function directDestinations(ix: MapIndex, unit: Unit): ProvinceId[] {
  const list =
    unit.type === 'army'
      ? ix.armyDestinations(unit.province)
      : ix.fleetDestinations(unit.province, unit.coast).map((d) => d.province);
  return [...new Set(list)];
}

function ordersPhase(ix: MapIndex, state: GameState, unit: Unit): Order[] {
  const nation = unit.nation;
  const here = refOf(unit);
  const candidates: Order[] = [{ kind: 'hold', nation, unit: here }];

  if (unit.type === 'army') {
    for (const to of directDestinations(ix, unit)) {
      candidates.push({ kind: 'move', nation, unit: here, to });
    }
  } else {
    for (const d of ix.fleetDestinations(unit.province, unit.coast)) {
      candidates.push(
        d.coast === undefined
          ? { kind: 'move', nation, unit: here, to: d.province }
          : { kind: 'move', nation, unit: here, to: d.province, toCoast: d.coast },
      );
    }
  }

  for (const other of state.units) {
    if (other.province === unit.province) continue;
    const target = refOf(other);
    if (canReach(ix, unit, other.province)) {
      candidates.push({ kind: 'support', nation, unit: here, target });
    }
    for (const to of directDestinations(ix, other)) {
      if (to !== unit.province && canReach(ix, unit, to)) {
        candidates.push({ kind: 'support', nation, unit: here, target, to });
      }
    }
  }

  return candidates.filter((order) => 'ok' in checkOrder(ix, state, unit, order));
}

/** Every legal Order for a Unit in the current Phase. */
export function legalOrders(map: MapData, state: GameState, unit: Unit): Order[] {
  const ix = indexOf(map);
  if (state.phase === 'orders') return ordersPhase(ix, state, unit);
  return [];
}
