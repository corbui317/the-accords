import type { MapIndex } from './map-index.ts';
import { name } from './order-check.ts';
import type {
  Coast,
  Destination,
  GameState,
  NationId,
  Order,
  OrderResult,
  ProvinceId,
  Unit,
} from './types.ts';
import { disbandFor } from './unit-ref.ts';

export function countSupplyCenters(state: GameState, nation: NationId): number {
  return Object.values(state.supplyCenters).filter((owner) => owner === nation).length;
}

/** Supply Centers a Nation owns, that are its homes, and that have no Unit on them. */
export function buildSites(ix: MapIndex, state: GameState, nation: NationId): ProvinceId[] {
  return ix
    .homeSupplyCenters(nation)
    .filter(
      (id) => state.supplyCenters[id] === nation && !state.units.some((u) => u.province === id),
    );
}

export interface Balance {
  nation: NationId;
  supplyCenters: number;
  units: number;
  /** Positive: may build this many. Negative: must disband this many. */
  delta: number;
}

/** Balance sheet of every Nation still in the Game. */
export function balances(ix: MapIndex, state: GameState): Balance[] {
  return ix.map.nations
    .filter((n) => !state.eliminated.includes(n.id))
    .map((n) => {
      const supplyCenters = countSupplyCenters(state, n.id);
      const units = state.units.filter((u) => u.nation === n.id).length;
      return { nation: n.id, supplyCenters, units, delta: supplyCenters - units };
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

/**
 * Moves from the nearest home Supply Center, by the paths this kind of Unit can take. A Fleet
 * is followed coast by coast, so it never hops between the coasts of a two-coast Province.
 */
function distanceFromHome(ix: MapIndex, unit: Unit): number {
  const homes = new Set(ix.homeSupplyCenters(unit.nation));
  const key = (p: Destination): string =>
    p.coast === undefined ? p.province : `${p.province}/${p.coast}`;
  const start: Destination =
    unit.type === 'fleet' && unit.coast !== undefined
      ? { province: unit.province, coast: unit.coast }
      : { province: unit.province };
  const seen = new Set<string>([key(start)]);
  let frontier: Destination[] = [start];
  for (let distance = 0; frontier.length > 0; distance++) {
    if (frontier.some((p) => homes.has(p.province))) return distance;
    const next: Destination[] = [];
    for (const place of frontier) {
      const around: Destination[] =
        unit.type === 'army'
          ? ix.armyDestinations(place.province).map((province) => ({ province }))
          : ix.fleetDestinations(place.province, place.coast);
      for (const other of around) {
        if (!seen.has(key(other))) {
          seen.add(key(other));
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
        } else if (state.supplyCenters[id] !== nation) {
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
          // As for Moves (ADR 0005), a coast only counts for a two-coast Province.
          if (type === 'fleet' && ix.coasts(id).length > 0 && order.unit.coast !== undefined) {
            unit.coast = order.unit.coast;
          }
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
          order: disbandFor(unit),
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
