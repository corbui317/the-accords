import { indexOf, type MapIndex } from './map-index.js';
import { checkOrder, name } from './order-check.js';
import { Resolver, type Entry } from './resolver.js';
import type {
  Destination,
  DislodgedResult,
  DislodgedUnit,
  GameState,
  MapData,
  Order,
  OrderResult,
  ProvinceId,
  Unit,
} from './types.js';
import { retreatOptions } from './retreats.js';

export interface MovementOutcome {
  results: OrderResult[];
  units: Unit[];
  dislodged: DislodgedUnit[];
  dislodgedResults: DislodgedResult[];
  standoffs: ProvinceId[];
}

function unitAt(state: GameState, province: ProvinceId): Unit | undefined {
  return state.units.find((u) => u.province === province);
}

function holdFor(unit: Unit): Order {
  return { kind: 'hold', nation: unit.nation, unit: { type: unit.type, province: unit.province } };
}

/** Pairs every Unit with exactly one Entry, setting aside Orders that cannot apply. */
function buildEntries(
  ix: MapIndex,
  state: GameState,
  orders: Order[],
): { entries: Entry[]; rejected: OrderResult[] } {
  const rejected: OrderResult[] = [];
  const reject = (order: Order, reason: string): void => {
    rejected.push({ order, outcome: 'invalid', reason });
  };
  const byProvince = new Map<ProvinceId, Order[]>();
  for (const order of orders) {
    const unit = unitAt(state, order.unit.province);
    if (!unit || unit.type !== order.unit.type) {
      const what = order.unit.type === 'army' ? 'Army' : 'Fleet';
      reject(order, `There is no ${what} in ${name(ix, order.unit.province)}`);
    } else if (unit.nation !== order.nation) {
      reject(order, `The Unit in ${name(ix, unit.province)} belongs to another Nation`);
    } else if (state.civilDisorder.includes(unit.nation)) {
      reject(order, `${unit.nation} is in Civil Disorder, so its Units hold`);
    } else {
      byProvince.set(unit.province, [...(byProvince.get(unit.province) ?? []), order]);
    }
  }

  const entries: Entry[] = [];
  for (const unit of state.units) {
    const given = byProvince.get(unit.province) ?? [];
    const base = {
      unit,
      from: unit.province,
      nation: unit.nation,
      convoyed: false,
      paradoxFailed: false,
      state: 0,
      resolution: false,
    };
    const orderOrHold = given.length === 1 ? (given[0] as Order) : undefined;
    if (given.length > 1) {
      for (const order of given) {
        reject(order, `The Unit in ${name(ix, unit.province)} was given more than one Order`);
      }
    }
    if (!orderOrHold) {
      entries.push({ ...base, order: holdFor(unit), implicit: true, kind: 'hold' });
      continue;
    }
    const checked = checkOrder(ix, state, unit, orderOrHold);
    if ('reason' in checked) {
      entries.push({
        ...base,
        order: orderOrHold,
        implicit: false,
        kind: 'hold',
        invalid: checked.reason,
      });
    } else {
      entries.push({
        ...base,
        order: orderOrHold,
        implicit: false,
        ...checked.ok,
        convoyed: checked.ok.convoyed ?? false,
      });
    }
  }
  return { entries, rejected };
}

export function adjudicateMovement(
  map: MapData,
  state: GameState,
  orders: Order[],
): MovementOutcome {
  const ix = indexOf(map);
  const { entries, rejected } = buildEntries(ix, state, orders);
  const resolver = new Resolver(ix, entries);
  const ordered = [...entries].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));
  for (const entry of ordered) resolver.resolve(entry);

  const moved = new Map<Entry, boolean>();
  for (const entry of ordered) moved.set(entry, entry.kind === 'move' && resolver.resolve(entry));

  const results: OrderResult[] = [...rejected];
  const dislodged: DislodgedUnit[] = [];
  const dislodgedEntries: Entry[] = [];
  for (const entry of ordered) {
    const attacker = resolver.isDislodgedFinally(entry) ? resolver.dislodgedBy(entry) : undefined;
    if (attacker) {
      const record: DislodgedUnit = { unit: entry.unit, from: attacker.from };
      if (attacker.convoyed) record.byConvoy = true;
      dislodged.push(record);
      dislodgedEntries.push(entry);
    }
    results.push(describe(ix, resolver, entry, attacker));
  }

  const dislodgedSet = new Set(dislodgedEntries);
  const units: Unit[] = [];
  for (const entry of ordered) {
    if (dislodgedSet.has(entry)) continue;
    if (moved.get(entry) && entry.to !== undefined) {
      const unit: Unit = { nation: entry.nation, type: entry.unit.type, province: entry.to };
      if (entry.unit.type === 'fleet' && entry.toCoast !== undefined) unit.coast = entry.toCoast;
      units.push(unit);
    } else {
      units.push({ ...entry.unit });
    }
  }

  // A standoff: an empty Province that two or more Moves tried to enter.
  const attempts = new Map<ProvinceId, number>();
  for (const entry of ordered) {
    if (entry.kind === 'move' && entry.to !== undefined && resolver.pathOk(entry)) {
      attempts.set(entry.to, (attempts.get(entry.to) ?? 0) + 1);
    }
  }
  const occupied = new Set(units.map((u) => u.province));
  const standoffs = [...attempts]
    .filter(([province, count]) => count >= 2 && !occupied.has(province))
    .map(([province]) => province)
    .sort();

  const dislodgedResults: DislodgedResult[] = dislodged.map((d) => {
    const retreats: Destination[] = retreatOptions(ix, d, units, standoffs);
    const result: DislodgedResult = { unit: d.unit, from: d.from, retreats };
    if (d.byConvoy) result.byConvoy = true;
    return result;
  });

  return { results, units, dislodged, dislodgedResults, standoffs };
}

function describe(
  ix: MapIndex,
  resolver: Resolver,
  entry: Entry,
  attacker: Entry | undefined,
): OrderResult {
  const base = { order: entry.order, ...(entry.implicit ? { implicit: true } : {}) };
  if (entry.invalid !== undefined) {
    return { ...base, outcome: 'invalid', reason: entry.invalid };
  }
  const dislodgedReason = attacker
    ? `Dislodged by the Unit that moved in from ${name(ix, attacker.from)}`
    : undefined;
  switch (entry.kind) {
    case 'hold':
    case 'convoy':
      return dislodgedReason
        ? { ...base, outcome: 'dislodged', reason: dislodgedReason }
        : { ...base, outcome: 'succeeded' };
    case 'move': {
      if (resolver.resolve(entry)) return { ...base, outcome: 'succeeded' };
      if (dislodgedReason) {
        return { ...base, outcome: 'dislodged', reason: `The Move failed, and ${dislodgedReason}` };
      }
      if (entry.convoyed && !resolver.pathOk(entry)) {
        return {
          ...base,
          outcome: 'failed',
          reason: 'No unbroken chain of convoying Fleets carries the Army',
        };
      }
      return {
        ...base,
        outcome: 'bounced',
        reason: `Not strong enough to enter ${name(ix, entry.to ?? entry.from)}`,
      };
    }
    case 'support': {
      const status = resolver.supportStatus(entry);
      if (status === 'given') return { ...base, outcome: 'succeeded' };
      if (status === 'cut')
        return { ...base, outcome: 'cut', reason: 'Support was cut by an attack' };
      if (status === 'dislodged') {
        return { ...base, outcome: 'dislodged', reason: `The supporting Unit was dislodged` };
      }
      return {
        ...base,
        outcome: 'failed',
        reason: 'The supported Unit has no matching Order, so the Support does nothing',
      };
    }
  }
}
