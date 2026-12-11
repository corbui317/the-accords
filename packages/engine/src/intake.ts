import { formatOrder } from './notation.ts';
import { legalBuilds, legalOrders } from './legal.ts';
import type { GameState, MapData, NationId, Order, Unit } from './types.ts';

// Order intake: what a Nation may order in the current Phase, and the check on a list of Orders
// a Seat wants to save. The browser offers exactly the legal Orders and the app server accepts
// nothing outside them, so the engine stays the single source of what is legal.

/** The Units that can be given an Order this Phase: dislodged Units in a retreat Phase. */
export function orderableUnits(state: GameState, nation: NationId): Unit[] {
  return state.phase === 'retreats'
    ? state.dislodged.filter((d) => d.unit.nation === nation).map((d) => d.unit)
    : state.units.filter((u) => u.nation === nation);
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
  const owned = Object.values(state.supplyCenters).filter((n) => n === nation).length;
  return owned - state.units.filter((u) => u.nation === nation).length;
}

/** One Order per Unit (builds: one per Province), whatever the Unit, so a key identifies it. */
export function unitKeyOf(order: Order): string {
  return `${order.kind === 'build' ? 'build' : 'unit'}:${order.unit.province}`;
}

/** Why one submitted Order failed: its place in the list and the reason. */
export type OrderProblem = { index: number; reason: string };

export type Intake =
  | { ok: true; orders: Order[] }
  | {
      ok: false;
      /** The whole refusal as one sentence, for callers that show a single message. */
      error: string;
      /** A reason for every failing Order. */
      problems: OrderProblem[];
      /** Reasons that belong to the list, not one Order: Game over, too many builds or disbands. */
      general: string[];
    };

/**
 * Checks a list of Orders a Seat wants to save. Every Order must be one of the legal Orders for
 * that Nation, with at most one per Unit. On success returns the engine's own copies of the
 * Orders; on failure a reason for each failing Order, not just the first.
 */
export function checkOrders(
  map: MapData,
  state: GameState,
  nation: NationId,
  wanted: unknown,
): Intake {
  const refuse = (problems: OrderProblem[], general: string[]): Intake => ({
    ok: false,
    error: [...general, ...problems.map((p) => p.reason)].join('; '),
    problems,
    general,
  });
  if (state.finished) return refuse([], ['The Game is over']);
  if (!Array.isArray(wanted)) return refuse([], ['Orders must be a list']);
  const legal = new Map<string, Order>();
  for (const o of legalFor(map, state, nation)) legal.set(formatOrder(o), o);
  const seen = new Set<string>();
  const accepted: Order[] = [];
  const problems: OrderProblem[] = [];
  (wanted as Order[]).forEach((raw, index) => {
    let key: string;
    try {
      key = formatOrder(raw);
      if (typeof key !== 'string') throw new Error('unknown kind');
    } catch {
      problems.push({ index, reason: 'That is not an Order' });
      return;
    }
    const order = raw.nation === nation ? legal.get(key) : undefined;
    if (!order) {
      problems.push({ index, reason: `Not a legal Order for ${nation}: ${key}` });
      return;
    }
    const unitKey = unitKeyOf(order);
    if (seen.has(unitKey)) {
      problems.push({ index, reason: `Two Orders for the same Unit: ${key}` });
      return;
    }
    seen.add(unitKey);
    accepted.push(order);
  });
  const general: string[] = [];
  if (state.phase === 'adjustments') {
    const delta = adjustment(state, nation);
    const builds = accepted.filter((o) => o.kind === 'build').length;
    const disbands = accepted.length - builds;
    if (builds > Math.max(0, delta)) {
      general.push(`${nation} may only build ${Math.max(0, delta)} Unit(s)`);
    }
    if (disbands > Math.max(0, -delta)) {
      general.push(`${nation} may only disband ${Math.max(0, -delta)} Unit(s)`);
    }
  }
  if (problems.length > 0 || general.length > 0) return refuse(problems, general);
  return { ok: true, orders: accepted };
}
