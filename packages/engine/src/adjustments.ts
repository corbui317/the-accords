import type { MapIndex } from './map-index.js';
import { name } from './order-check.js';
import type {
  Coast,
  GameState,
  NationId,
  Order,
  OrderResult,
  ProvinceId,
  Unit,
  UnitRef,
} from './types.js';

export function countCenters(state: GameState, nation: NationId): number {
  return Object.values(state.centers).filter((owner) => owner === nation).length;
}

/** Supply Centers a Nation owns, that are its homes, and that have no Unit on them. */
export function buildSites(ix: MapIndex, state: GameState, nation: NationId): ProvinceId[] {
  return ix
    .homeCenters(nation)
    .filter((id) => state.centers[id] === nation && !state.units.some((u) => u.province === id));
}

export interface Balance {
  nation: NationId;
  centers: number;
  units: number;
  /** Positive: may build this many. Negative: must disband this many. */
  delta: number;
}

/** Balance sheet of every Nation still in the Game. */
export function balances(ix: MapIndex, state: GameState): Balance[] {
  return ix.map.nations
    .filter((n) => !state.eliminated.includes(n.id))
    .map((n) => {
      const centers = countCenters(state, n.id);
      const units = state.units.filter((u) => u.nation === n.id).length;
      return { nation: n.id, centers, units, delta: centers - units };
    });
}

/** Whether a Nation has anything to do in a Winter adjustment Phase. */
export function needsAdjustment(ix: MapIndex, state: GameState, balance: Balance): boolean {
  if (balance.delta < 0) return true;
  if (balance.delta === 0 || state.civilDisorder.includes(balance.nation)) return false;
  return buildSites(ix, state, balance.nation).length > 0;
}

export function nationsNeedingAdjustment(ix: MapIndex, state: GameState): NationId[] {
  return balances(ix, state)
    .filter((b) => needsAdjustment(ix, state, b))
    .map((b) => b.nation);
}

/** Moves from the nearest home Supply Center, by the paths this kind of Unit can take. */
function distanceFromHome(ix: MapIndex, unit: Unit): number {
  const homes = new Set(ix.homeCenters(unit.nation));
  const seen = new Set<ProvinceId>([unit.province]);
  let frontier: ProvinceId[] = [unit.province];
  for (let distance = 0; frontier.length > 0; distance++) {
    if (frontier.some((id) => homes.has(id))) return distance;
    const next: ProvinceId[] = [];
    for (const id of frontier) {
      const around =
        unit.type === 'army'
          ? ix.armyDestinations(id)
          : ix.fleetDestinations(id).map((d) => d.province);
      for (const other of around) {
        if (!seen.has(other)) {
          seen.add(other);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  return Number.POSITIVE_INFINITY;
}

/**
 * The Units a Nation loses when it chooses none: farthest from home first, Fleets before
 * Armies at equal distance, then by the Province name in alphabetical order.
 */
export function disbandOrder(ix: MapIndex, units: Unit[]): Unit[] {
  const keyed = units.map((unit) => ({ unit, distance: distanceFromHome(ix, unit) }));
  keyed.sort((a, b) => {
    if (a.distance !== b.distance) return a.distance > b.distance ? -1 : 1;
    if (a.unit.type !== b.unit.type) return a.unit.type === 'fleet' ? -1 : 1;
    return name(ix, a.unit.province).localeCompare(name(ix, b.unit.province), 'en');
  });
  return keyed.map((k) => k.unit);
}

function refOf(unit: Unit): UnitRef {
  const ref: UnitRef = { type: unit.type, province: unit.province };
  if (unit.coast !== undefined) ref.coast = unit.coast;
  return ref;
}

/** The Orders that would be legal builds for a Nation (none in Civil Disorder). */
export function legalBuildOrders(ix: MapIndex, state: GameState, nation: NationId): Order[] {
  const balance = balances(ix, state).find((b) => b.nation === nation);
  if (!balance || balance.delta <= 0 || state.civilDisorder.includes(nation)) return [];
  const result: Order[] = [];
  for (const id of buildSites(ix, state, nation)) {
    const province = ix.province(id);
    if (!province) continue;
    result.push({ kind: 'build', nation, unit: { type: 'army', province: id } });
    if (province.kind === 'coastal') {
      const coasts = ix.coasts(id);
      if (coasts.length === 0) {
        result.push({ kind: 'build', nation, unit: { type: 'fleet', province: id } });
      } else {
        for (const coast of coasts) {
          result.push({ kind: 'build', nation, unit: { type: 'fleet', province: id, coast } });
        }
      }
    }
  }
  return result;
}

export interface AdjustmentOutcome {
  results: OrderResult[];
  units: Unit[];
}

/** Resolves a Winter adjustment Phase: builds, chosen disbands, and automatic disbands. */
export function adjudicateAdjustments(
  ix: MapIndex,
  state: GameState,
  orders: Order[],
): AdjustmentOutcome {
  const results: OrderResult[] = [];
  const removed: Unit[] = [];
  const built: Unit[] = [];
  const handled = new Set<Order>();

  for (const balance of balances(ix, state)) {
    const { nation, delta } = balance;
    const mine = orders.filter((o) => o.nation === nation);
    mine.forEach((o) => handled.add(o));
    const civil = state.civilDisorder.includes(nation);
    const sites = buildSites(ix, state, nation);
    const disbanded: Unit[] = [];
    const builtHere: string[] = [];

    for (const order of mine) {
      const reject = (reason: string): void => {
        results.push({ order, outcome: 'invalid', reason });
      };
      if (civil) {
        reject(
          `${nation} is in Civil Disorder: it builds nothing and disbands as the game chooses`,
        );
      } else if (order.kind === 'disband') {
        const unit = state.units.find(
          (u) =>
            u.nation === nation && u.province === order.unit.province && u.type === order.unit.type,
        );
        if (!unit) reject(`${nation} has no such Unit in ${name(ix, order.unit.province)}`);
        else if (delta >= 0) reject(`${nation} does not have to disband any Unit`);
        else if (disbanded.includes(unit)) reject('That Unit was already ordered to disband');
        else if (disbanded.length >= -delta)
          reject(`${nation} only has to disband ${-delta} Unit(s)`);
        else {
          disbanded.push(unit);
          results.push({ order, outcome: 'succeeded' });
        }
      } else if (order.kind === 'build') {
        const { province: id, type } = order.unit;
        const province = ix.province(id);
        if (!province) reject(`There is no Province "${id}"`);
        else if (delta <= 0) reject(`${nation} has no Supply Center to spare, so it cannot build`);
        else if (!province.supplyCenter || province.home !== nation) {
          reject(`${province.name} is not a home Supply Center of ${nation}`);
        } else if (state.centers[id] !== nation) {
          reject(`${nation} does not own ${province.name} now`);
        } else if (!sites.includes(id)) {
          reject(`${province.name} is occupied`);
        } else if (builtHere.includes(id)) {
          reject(`${province.name} already has a build this Phase`);
        } else if (builtHere.length >= delta) {
          reject(`${nation} may only build ${delta} Unit(s)`);
        } else if (type === 'fleet' && province.kind !== 'coastal') {
          reject(`A Fleet cannot be built in ${province.name}, which is inland`);
        } else if (type === 'army' && province.kind === 'sea') {
          reject(`An Army cannot be built at sea`);
        } else if (type === 'fleet' && ix.coasts(id).length > 0 && order.unit.coast === undefined) {
          reject(`${province.name} has two coasts: the build must name one`);
        } else if (
          type === 'fleet' &&
          ix.coasts(id).length > 0 &&
          !ix.coasts(id).includes(order.unit.coast as Coast)
        ) {
          reject(`${province.name} has no ${order.unit.coast} coast`);
        } else {
          builtHere.push(id);
          const unit: Unit = { nation, type, province: id };
          if (type === 'fleet' && order.unit.coast !== undefined) unit.coast = order.unit.coast;
          built.push(unit);
          results.push({ order, outcome: 'succeeded' });
        }
      } else {
        reject(`A ${order.kind} order is not allowed in a winter adjustment phase`);
      }
    }

    if (delta < 0 && disbanded.length < -delta) {
      const remaining = state.units.filter((u) => u.nation === nation && !disbanded.includes(u));
      const chosen = disbandOrder(ix, remaining).slice(0, -delta - disbanded.length);
      for (const unit of chosen) {
        disbanded.push(unit);
        results.push({
          order: { kind: 'disband', nation, unit: refOf(unit) },
          outcome: 'succeeded',
          reason: `${nation} chose no Unit to disband: this one is farthest from home`,
          implicit: true,
        });
      }
    }
    removed.push(...disbanded);
  }

  for (const order of orders) {
    if (!handled.has(order)) {
      results.push({ order, outcome: 'invalid', reason: `${order.nation} is not in the Game` });
    }
  }

  const units = state.units.filter((u) => !removed.includes(u)).map((u) => ({ ...u }));
  units.push(...built);
  return { results, units };
}
