import { formatOrder, legalBuilds, legalOrders } from '@accords/engine';
import type { GameState, MapData, NationId, Order, Unit } from '@accords/engine';

// What a Nation may order in the current Phase, straight from the engine. The browser offers
// exactly this list, and the app server (which runs a bundle built from this file) accepts nothing
// outside it, so the engine stays the single source of what is legal.

/** The Units that can be given an Order this Phase: dislodged Units in a retreat Phase. */
export function orderableUnits(state: GameState, nation: NationId): Unit[] {
  return state.phase === 'retreats'
    ? state.dislodged.filter((d) => d.unit.nation === nation).map((d) => d.unit)
    : state.units.filter((u) => u.nation === nation);
}

/** Every legal Order for one Unit. */
export function legalForUnit(map: MapData, state: GameState, unit: Unit): Order[] {
  return legalOrders(map, state, unit);
}

/** Every legal Order for a Nation in this Phase, builds included. */
export function legalFor(map: MapData, state: GameState, nation: NationId): Order[] {
  return [
    ...orderableUnits(state, nation).flatMap((u) => legalOrders(map, state, u)),
    ...legalBuilds(map, state, nation),
  ];
}

/** Supply Centers a Nation owns minus its Units: positive means builds, negative disbands. */
export function adjustment(state: GameState, nation: NationId): number {
  const centers = Object.values(state.supplyCenters).filter((n) => n === nation).length;
  return centers - state.units.filter((u) => u.nation === nation).length;
}

/** One Order per Unit (builds: one per Province), whatever the Unit, so a key identifies the slot. */
export function slotOf(order: Order): string {
  return `${order.kind === 'build' ? 'build' : 'unit'}:${order.unit.province}`;
}

export type Checked = { ok: true; orders: Order[] } | { ok: false; error: string };

/**
 * Checks a list of Orders a Seat wants to save. Every Order must be one of the legal Orders
 * for that Nation, with at most one per Unit. Returns the engine's own copies of the Orders.
 */
export function checkOrders(
  map: MapData,
  state: GameState,
  nation: NationId,
  wanted: unknown,
): Checked {
  if (state.finished) return { ok: false, error: 'The Game is over' };
  if (!Array.isArray(wanted)) return { ok: false, error: 'Orders must be a list' };
  const legal = new Map<string, Order>();
  for (const o of legalFor(map, state, nation)) legal.set(formatOrder(o), o);
  const slots = new Set<string>();
  const accepted: Order[] = [];
  for (const raw of wanted as Order[]) {
    let key: string;
    try {
      key = formatOrder(raw);
    } catch {
      return { ok: false, error: 'That is not an Order' };
    }
    const order = raw.nation === nation ? legal.get(key) : undefined;
    if (!order) return { ok: false, error: `Not a legal Order for ${nation}: ${key}` };
    const slot = slotOf(order);
    if (slots.has(slot)) return { ok: false, error: `Two Orders for the same Unit: ${key}` };
    slots.add(slot);
    accepted.push(order);
  }
  if (state.phase === 'adjustments') {
    const delta = adjustment(state, nation);
    const builds = accepted.filter((o) => o.kind === 'build').length;
    const disbands = accepted.length - builds;
    if (builds > Math.max(0, delta)) {
      return { ok: false, error: `${nation} may only build ${Math.max(0, delta)} Unit(s)` };
    }
    if (disbands > Math.max(0, -delta)) {
      return { ok: false, error: `${nation} may only disband ${Math.max(0, -delta)} Unit(s)` };
    }
  }
  return { ok: true, orders: accepted };
}
