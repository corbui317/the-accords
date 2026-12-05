import { disbandFor } from './unit-ref.js';
import type { MapIndex } from './map-index.js';
import type {
  Destination,
  DislodgedUnit,
  GameState,
  Order,
  OrderResult,
  ProvinceId,
  Unit,
} from './types.js';

/**
 * Where a dislodged Unit may retreat: adjacent and enterable, empty, not the Province its
 * attacker came from (unless the attacker came by Convoy), and not left empty by a standoff.
 */
export function retreatOptions(
  ix: MapIndex,
  dislodged: DislodgedUnit,
  units: Unit[],
  standoffs: ProvinceId[],
): Destination[] {
  const { unit } = dislodged;
  const candidates: Destination[] =
    unit.type === 'army'
      ? ix.armyDestinations(unit.province).map((province) => ({ province }))
      : ix.fleetDestinations(unit.province, unit.coast);
  return candidates.filter(({ province }) => {
    if (units.some((u) => u.province === province)) return false;
    if (standoffs.includes(province)) return false;
    if (province === dislodged.from && !dislodged.byConvoy) return false;
    return true;
  });
}

function destinationText(ix: MapIndex, order: Extract<Order, { kind: 'retreat' }>): string {
  return ix.province(order.to)?.name ?? order.to;
}

export interface RetreatOutcome {
  results: OrderResult[];
  units: Unit[];
}

/** Resolves a retreat Phase: legal retreats move, everything else is disbanded. */
export function adjudicateRetreats(
  ix: MapIndex,
  state: GameState,
  orders: Order[],
): RetreatOutcome {
  const results: OrderResult[] = [];
  const reject = (order: Order, reason: string): void => {
    results.push({ order, outcome: 'invalid', reason });
  };

  const given = new Map<DislodgedUnit, Order[]>();
  for (const order of orders) {
    if (order.kind !== 'retreat' && order.kind !== 'disband') {
      const there = state.dislodged.some((d) => d.unit.province === order.unit.province);
      reject(
        order,
        there
          ? `A Unit waiting to retreat can only retreat or disband, not ${order.kind}`
          : `Only dislodged Units can be ordered in a retreat phase`,
      );
      continue;
    }
    const record = state.dislodged.find((d) => d.unit.province === order.unit.province);
    if (!record || record.unit.type !== order.unit.type) {
      reject(
        order,
        `No dislodged ${order.unit.type} is waiting to retreat from ${order.unit.province}`,
      );
    } else if (record.unit.nation !== order.nation) {
      reject(order, 'That Unit belongs to another Nation');
    } else if (state.civilDisorder.includes(record.unit.nation)) {
      reject(order, `${record.unit.nation} is in Civil Disorder, so its Units disband`);
    } else {
      given.set(record, [...(given.get(record) ?? []), order]);
    }
  }

  interface Pending {
    record: DislodgedUnit;
    order: Order;
    destination?: Destination;
    invalidRetreat?: boolean;
  }
  const pending: Pending[] = [];
  for (const record of state.dislodged) {
    const orders = given.get(record) ?? [];
    const choices = retreatOptions(ix, record, state.units, state.standoffs);
    if (orders.length > 1) {
      for (const order of orders) reject(order, 'The Unit was given more than one Order');
    }
    const order = orders.length === 1 ? (orders[0] as Order) : undefined;
    if (order === undefined) {
      pending.push({ record, order: disbandFor(record.unit) });
      continue;
    }
    if (order.kind === 'disband') {
      pending.push({ record, order });
      continue;
    }
    if (order.kind !== 'retreat') continue; // narrows the type: only retreats and disbands reach here
    // As for Moves (ADR 0005), a coast only counts for a Fleet entering a two-coast Province.
    const toCoast =
      record.unit.type === 'fleet' && ix.coasts(order.to).length > 0 ? order.toCoast : undefined;
    const matches = choices.filter(
      (o) => o.province === order.to && (toCoast === undefined || o.coast === toCoast),
    );
    const [only, ...rest] = matches;
    if (only === undefined) {
      reject(order, `The Unit cannot retreat to ${destinationText(ix, order)}`);
      pending.push({ record, order: disbandFor(record.unit), invalidRetreat: true });
    } else if (rest.length > 0) {
      reject(
        order,
        `${destinationText(ix, order)} has two coasts the Unit can reach: the Order must name one`,
      );
      pending.push({ record, order: disbandFor(record.unit), invalidRetreat: true });
    } else {
      pending.push({ record, order, destination: only });
    }
  }

  const units: Unit[] = state.units.map((u) => ({ ...u }));
  for (const entry of pending) {
    const { record, order, destination } = entry;
    const implicit = !orders.includes(order);
    const base = implicit ? { implicit: true } : {};
    if (destination === undefined) {
      const reason = entry.invalidRetreat
        ? 'The retreat Order was invalid, so the Unit disbands'
        : order.kind === 'disband' && !implicit
          ? 'Disbanded as ordered'
          : 'No retreat was ordered: the Unit disbands';
      results.push({ order, outcome: 'disbanded', reason, ...base });
      continue;
    }
    const rivals = pending.filter(
      (p) => p !== entry && p.destination?.province === destination.province,
    );
    if (rivals.length > 0) {
      results.push({
        order,
        outcome: 'disbanded',
        reason: `Another Unit also retreated to ${ix.province(destination.province)?.name ?? destination.province}, so both disband`,
      });
      continue;
    }
    const moved: Unit = {
      nation: record.unit.nation,
      type: record.unit.type,
      province: destination.province,
    };
    if (destination.coast !== undefined) moved.coast = destination.coast;
    units.push(moved);
    results.push({ order, outcome: 'succeeded' });
  }
  return { results, units };
}
