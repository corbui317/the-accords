import type { MapIndex } from './map-index.js';
import type { Coast, GameState, Order, ProvinceId, Unit } from './types.js';

/** The facts the resolver needs about a valid Order of the orders Phase. */
export interface Checked {
  kind: 'hold' | 'move' | 'support' | 'convoy';
  to?: ProvinceId;
  toCoast?: Coast;
  /** A Move that needs a chain of Convoys (explicitly, or because it is not adjacent). */
  convoyed?: boolean;
  /** Support and Convoy: the Province of the Unit being supported or carried. */
  target?: ProvinceId;
  /** Support only: the Province the supported Unit moves into. Absent: support to hold. */
  supportTo?: ProvinceId;
}

export type CheckResult = { ok: Checked } | { reason: string };

export function name(ix: MapIndex, id: ProvinceId): string {
  return ix.province(id)?.name ?? id;
}

function unitWord(unit: Unit): string {
  return unit.type === 'army' ? 'Army' : 'Fleet';
}

/** Whether a Unit could move into a Province (ignoring which coast, and Convoys). */
export function canReach(ix: MapIndex, unit: Unit, to: ProvinceId): boolean {
  return unit.type === 'army'
    ? ix.armyAdjacent(unit.province, to)
    : ix.fleetCanReach(unit.province, unit.coast, to);
}

/**
 * Whether a chain of Fleets standing in sea Provinces (of any Nation) links two coastal
 * Provinces. A cheap test that a convoyed Move is not hopeless, before any Convoy Orders
 * are looked at.
 */
export function seaRouteExists(
  ix: MapIndex,
  state: GameState,
  from: ProvinceId,
  to: ProvinceId,
): boolean {
  const fleetSeas = new Set(
    state.units.filter((u) => u.type === 'fleet' && ix.isSea(u.province)).map((u) => u.province),
  );
  const goal = new Set(ix.adjacentSeas(to));
  const seen = new Set<ProvinceId>();
  const queue = ix.adjacentSeas(from).filter((sea) => fleetSeas.has(sea));
  while (queue.length > 0) {
    const sea = queue.shift() as ProvinceId;
    if (seen.has(sea)) continue;
    seen.add(sea);
    if (goal.has(sea)) return true;
    for (const next of ix.adjacentSeas(sea)) if (fleetSeas.has(next)) queue.push(next);
  }
  return false;
}

/** Checks one Order of the orders Phase against the state. Impossible Orders get a reason. */
export function checkOrder(ix: MapIndex, state: GameState, unit: Unit, order: Order): CheckResult {
  switch (order.kind) {
    case 'hold':
      return { ok: { kind: 'hold' } };
    case 'move':
      return checkMove(ix, state, unit, order);
    case 'support':
      return checkSupport(ix, unit, order);
    case 'convoy':
      return checkConvoy(ix, unit, order);
    default:
      return { reason: `A ${order.kind} order is not allowed in an orders phase` };
  }
}

function checkMove(
  ix: MapIndex,
  state: GameState,
  unit: Unit,
  order: Extract<Order, { kind: 'move' }>,
): CheckResult {
  const { to } = order;
  const destination = ix.province(to);
  if (!destination) return { reason: `There is no Province "${to}"` };
  if (to === unit.province) return { reason: 'A Unit cannot move to the Province it is in' };

  if (unit.type === 'army') {
    if (destination.kind === 'sea') {
      return { reason: `An Army cannot enter ${destination.name}, which is a sea` };
    }
    const byLand = ix.armyAdjacent(unit.province, to);
    if (byLand && !order.viaConvoy) return { ok: { kind: 'move', to } };
    if (!ix.isCoastal(unit.province) || !ix.isCoastal(to)) {
      return {
        reason: `${name(ix, unit.province)} is not next to ${destination.name} and no Convoy can link them`,
      };
    }
    if (!seaRouteExists(ix, state, unit.province, to)) {
      return {
        reason: `${name(ix, unit.province)} is not next to ${destination.name} by land, and no Fleets stand in a sea route between them`,
      };
    }
    return { ok: { kind: 'move', to, convoyed: true } };
  }

  if (destination.kind === 'land') {
    return { reason: `A Fleet cannot enter ${destination.name}, which is inland` };
  }
  const reachable = ix
    .fleetDestinations(unit.province, unit.coast)
    .filter((d) => d.province === to);
  if (reachable.length === 0) {
    return {
      reason: `A Fleet in ${name(ix, unit.province)}${coastText(unit.coast)} is not next to ${destination.name}`,
    };
  }
  const coasts = ix.coasts(to);
  if (coasts.length === 0) return { ok: { kind: 'move', to } };
  const coastChoices = reachable.map((d) => d.coast).filter((c): c is Coast => c !== undefined);
  if (order.toCoast !== undefined) {
    if (!coastChoices.includes(order.toCoast)) {
      return {
        reason: `A Fleet in ${name(ix, unit.province)}${coastText(unit.coast)} cannot reach the ${order.toCoast} coast of ${destination.name}`,
      };
    }
    return { ok: { kind: 'move', to, toCoast: order.toCoast } };
  }
  const [only, ...others] = coastChoices;
  if (only !== undefined && others.length === 0) return { ok: { kind: 'move', to, toCoast: only } };
  return {
    reason: `${destination.name} has two coasts the Fleet can reach: the Order must name one`,
  };
}

function coastText(coast: Coast | undefined): string {
  return coast === undefined ? '' : ` (${coast} coast)`;
}

function checkSupport(
  ix: MapIndex,
  unit: Unit,
  order: Extract<Order, { kind: 'support' }>,
): CheckResult {
  const target = order.target.province;
  const destination = order.to ?? target;
  if (!ix.province(destination)) return { reason: `There is no Province "${destination}"` };
  if (!ix.province(target)) return { reason: `There is no Province "${target}"` };
  if (order.to !== undefined && order.to === target) {
    return { reason: 'A Unit cannot be supported in moving into its own Province' };
  }
  if (destination === unit.province) {
    return {
      reason: `A ${unitWord(unit)} cannot support into the Province it stands in`,
    };
  }
  if (!canReach(ix, unit, destination)) {
    return {
      reason: `The ${unitWord(unit)} in ${name(ix, unit.province)} could not move into ${name(ix, destination)}, so it cannot support there`,
    };
  }
  const checked: Checked = { kind: 'support', target };
  if (order.to !== undefined) checked.supportTo = order.to;
  return { ok: checked };
}

function checkConvoy(
  ix: MapIndex,
  unit: Unit,
  order: Extract<Order, { kind: 'convoy' }>,
): CheckResult {
  if (unit.type !== 'fleet') return { reason: 'Only Fleets can convoy' };
  if (!ix.isSea(unit.province)) {
    return {
      reason: `A Fleet can only convoy from a sea, and ${name(ix, unit.province)} is not one`,
    };
  }
  if (order.target.type !== 'army') return { reason: 'Only Armies can be convoyed' };
  if (!ix.province(order.target.province) || !ix.province(order.to)) {
    return { reason: 'The convoyed Move names a Province that does not exist' };
  }
  return { ok: { kind: 'convoy', target: order.target.province, to: order.to } };
}
