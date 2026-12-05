import type { MapData, Order, ProvinceId } from '@accords/engine';

// The tap-by-tap way of building an Order out of the engine's legal Orders for one Unit.
// Nothing here knows the rules: it only narrows the list the engine gave.

export type Kind = Order['kind'];

/** The Provinces to tap, in order, to pick this Order out of a Unit's legal Orders. */
export function taps(order: Order): ProvinceId[] {
  switch (order.kind) {
    case 'move':
    case 'retreat':
      return [order.to];
    case 'support':
      return order.to === undefined ? [order.target.province] : [order.target.province, order.to];
    case 'convoy':
      return [order.target.province, order.to];
    default:
      return [];
  }
}

export const kindLabels: Record<Kind, string> = {
  hold: 'Hold',
  move: 'Move',
  support: 'Support',
  convoy: 'Convoy',
  retreat: 'Retreat',
  disband: 'Disband',
  build: 'Build',
};

/** The kinds of Order a Unit has among its legal Orders, in the order buttons are shown. */
export function kindsOf(options: Order[]): Kind[] {
  const present = new Set(options.map((o) => o.kind));
  return (['hold', 'move', 'support', 'convoy', 'retreat', 'disband'] as const).filter((k) =>
    present.has(k),
  );
}

export type Narrowed = {
  /** Provinces that can be tapped next. */
  next: ProvinceId[];
  /** Orders that are complete after the taps so far (offered as buttons, or applied if alone). */
  complete: Order[];
};

export function narrow(options: Order[], kind: Kind, picks: ProvinceId[]): Narrowed {
  const matching = options.filter(
    (o) => o.kind === kind && picks.every((p, i) => taps(o)[i] === p),
  );
  const complete = matching.filter((o) => taps(o).length === picks.length);
  const next = [
    ...new Set(
      matching.filter((o) => taps(o).length > picks.length).map((o) => taps(o)[picks.length]),
    ),
  ].filter((p): p is ProvinceId => p !== undefined);
  return { next, complete };
}

/** An Order in plain words, for buttons and the list of the Player's Orders. */
export function describe(map: MapData, order: Order): string {
  const name = (id: ProvinceId, coast?: string) =>
    (map.provinces.find((p) => p.id === id)?.name ?? id) + (coast ? ` (${coast} coast)` : '');
  const unit = (u: { type: string; province: ProvinceId }) =>
    `${u.type === 'army' ? 'Army' : 'Fleet'} in ${name(u.province)}`;
  switch (order.kind) {
    case 'hold':
      return `${unit(order.unit)} holds`;
    case 'move':
      return `${unit(order.unit)} moves to ${name(order.to, order.toCoast)}${order.viaConvoy ? ' by Convoy' : ''}`;
    case 'retreat':
      return `${unit(order.unit)} retreats to ${name(order.to, order.toCoast)}`;
    case 'support':
      return order.to === undefined
        ? `${unit(order.unit)} supports ${unit(order.target)} to hold`
        : `${unit(order.unit)} supports ${unit(order.target)} into ${name(order.to)}`;
    case 'convoy':
      return `${unit(order.unit)} convoys ${unit(order.target)} to ${name(order.to)}`;
    case 'disband':
      return `${unit(order.unit)} disbands`;
    case 'build':
      return `Build ${order.unit.type === 'army' ? 'an Army' : 'a Fleet'} in ${name(order.unit.province, order.unit.coast)}`;
  }
}
