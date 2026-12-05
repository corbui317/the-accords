import { indexOf, type MapIndex } from './map-index.js';
import { canReach, checkOrder, seaRouteExists } from './order-check.js';
import { balances, legalBuildOrders } from './adjustments.js';
import { retreatOptions } from './retreats.js';
import { refOf } from './unit-ref.js';
import type { GameState, MapData, Order, ProvinceId, Unit } from './types.js';

/** The Provinces a Unit could move into by itself (without a Convoy). */
function directDestinations(ix: MapIndex, unit: Unit): ProvinceId[] {
  const list =
    unit.type === 'army'
      ? ix.armyDestinations(unit.province)
      : ix.fleetDestinations(unit.province, unit.coast).map((d) => d.province);
  return [...new Set(list)];
}

/** Sea Provinces holding a Fleet, in the same connected group as `sea`. */
function convoyGroup(ix: MapIndex, state: GameState, sea: ProvinceId): Set<ProvinceId> {
  const fleetSeas = new Set(
    state.units.filter((u) => u.type === 'fleet' && ix.isSea(u.province)).map((u) => u.province),
  );
  const group = new Set<ProvinceId>();
  const queue = [sea];
  while (queue.length > 0) {
    const current = queue.pop() as ProvinceId;
    if (group.has(current) || !fleetSeas.has(current)) continue;
    group.add(current);
    queue.push(...ix.adjacentSeas(current));
  }
  return group;
}

/** Coastal Provinces an Army could reach by Convoy, given the Fleets at sea. */
function convoyDestinations(ix: MapIndex, state: GameState, army: Unit): ProvinceId[] {
  if (!ix.isCoastal(army.province)) return [];
  return ix.map.provinces
    .filter((p) => p.kind === 'coastal' && p.id !== army.province)
    .filter((p) => seaRouteExists(ix, state, army.province, p.id))
    .map((p) => p.id);
}

function ordersPhase(ix: MapIndex, state: GameState, unit: Unit): Order[] {
  const onBoard = state.units.some(
    (u) => u.nation === unit.nation && u.province === unit.province && u.type === unit.type,
  );
  if (!onBoard || state.civilDisorder.includes(unit.nation)) return [];
  const nation = unit.nation;
  const here = refOf(unit);
  const candidates: Order[] = [{ kind: 'hold', nation, unit: here }];

  if (unit.type === 'army') {
    for (const to of directDestinations(ix, unit)) {
      candidates.push({ kind: 'move', nation, unit: here, to });
    }
    for (const to of convoyDestinations(ix, state, unit)) {
      candidates.push({ kind: 'move', nation, unit: here, to, viaConvoy: true });
      if (!ix.armyAdjacent(unit.province, to)) {
        candidates.push({ kind: 'move', nation, unit: here, to });
      }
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
    const reachable = new Set(directDestinations(ix, other));
    if (other.type === 'army')
      for (const to of convoyDestinations(ix, state, other)) reachable.add(to);
    for (const to of reachable) {
      if (to !== unit.province && canReach(ix, unit, to)) {
        candidates.push({ kind: 'support', nation, unit: here, target, to });
      }
    }
  }

  if (unit.type === 'fleet' && ix.isSea(unit.province)) {
    const group = convoyGroup(ix, state, unit.province);
    for (const army of state.units) {
      if (army.type !== 'army' || !ix.isCoastal(army.province)) continue;
      const start = new Set(ix.adjacentSeas(army.province));
      if (![...group].some((sea) => start.has(sea))) continue;
      for (const to of ix.map.provinces) {
        if (to.kind !== 'coastal' || to.id === army.province) continue;
        const goal = new Set(ix.adjacentSeas(to.id));
        if (![...group].some((sea) => goal.has(sea))) continue;
        candidates.push({ kind: 'convoy', nation, unit: here, target: refOf(army), to: to.id });
      }
    }
  }

  return candidates.filter((order) => 'ok' in checkOrder(ix, state, unit, order));
}

function retreatsPhase(ix: MapIndex, state: GameState, unit: Unit): Order[] {
  const record = state.dislodged.find(
    (d) => d.unit.province === unit.province && d.unit.type === unit.type,
  );
  if (!record || state.civilDisorder.includes(unit.nation)) return [];
  const here = refOf(record.unit);
  const orders: Order[] = retreatOptions(ix, record, state.units, state.standoffs).map((d) =>
    d.coast === undefined
      ? { kind: 'retreat', nation: unit.nation, unit: here, to: d.province }
      : { kind: 'retreat', nation: unit.nation, unit: here, to: d.province, toCoast: d.coast },
  );
  orders.push({ kind: 'disband', nation: unit.nation, unit: here });
  return orders;
}

/** Every legal Order for a Unit in the current Phase. */
export function legalOrders(map: MapData, state: GameState, unit: Unit): Order[] {
  const ix = indexOf(map);
  if (state.phase === 'orders') return ordersPhase(ix, state, unit);
  if (state.phase === 'retreats') return retreatsPhase(ix, state, unit);
  return adjustmentsPhase(ix, state, unit);
}

function adjustmentsPhase(ix: MapIndex, state: GameState, unit: Unit): Order[] {
  const balance = balances(ix, state).find((b) => b.nation === unit.nation);
  const owned = state.units.some(
    (u) => u.nation === unit.nation && u.province === unit.province && u.type === unit.type,
  );
  if (!balance || !owned || balance.delta >= 0 || state.civilDisorder.includes(unit.nation))
    return [];
  return [{ kind: 'disband', nation: unit.nation, unit: refOf(unit) }];
}

/** Every build a Nation could make in the current Winter adjustment Phase. */
export function legalBuilds(map: MapData, state: GameState, nation: string): Order[] {
  return state.phase === 'adjustments' ? legalBuildOrders(indexOf(map), state, nation) : [];
}
