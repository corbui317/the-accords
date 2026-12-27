import { pendingNations as pendingNationsOf } from './calendar.ts';
import { indexOf } from './map-index.ts';
import type { GameState, MapData, NationId } from './types.ts';

export * from './types.ts';
export { formatOrder, parseOrder, OrderParseError } from './notation.ts';
export { initialState } from './state.ts';
export { formatDate } from './date.ts';
export { adjudicate } from './adjudicate.ts';
export { legalBuilds, legalOrders } from './legal.ts';
export { adjustment, checkOrders, legalFor, orderableUnits, unitKeyOf } from './intake.ts';
export type { Intake, OrderProblem } from './intake.ts';
export { computerOrders } from './computer.ts';
export type { ComputerAdvice } from './computer.ts';
export { validateMap } from './validate-map.ts';
export type { MapProblem, MapProblemCode } from './validate-map.ts';

/** The Nations that still have Orders to submit in the current Phase. */
export function pendingNations(map: MapData, state: GameState): NationId[] {
  return pendingNationsOf(indexOf(map), state);
}
