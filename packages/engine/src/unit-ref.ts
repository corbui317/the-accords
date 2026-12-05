import type { Order, Unit, UnitRef } from './types.js';

/** The reference to a Unit that Orders use, carrying its coast when it has one. */
export function refOf(unit: Unit): UnitRef {
  const ref: UnitRef = { type: unit.type, province: unit.province };
  if (unit.coast !== undefined) ref.coast = unit.coast;
  return ref;
}

export function holdFor(unit: Unit): Order {
  return { kind: 'hold', nation: unit.nation, unit: refOf(unit) };
}

export function disbandFor(unit: Unit): Order {
  return { kind: 'disband', nation: unit.nation, unit: refOf(unit) };
}
