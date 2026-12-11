import { pendingNations as pendingNationsOf } from './calendar.js';
import { indexOf } from './map-index.js';
import type { GameState, MapData, NationId } from './types.js';

export * from './types.js';
export { formatOrder, parseOrder, OrderParseError } from './notation.js';
export { initialState } from './state.js';
export { adjudicate } from './adjudicate.js';
export { legalBuilds, legalOrders } from './legal.js';
export { adjustment, checkOrders, legalFor, orderableUnits, unitKeyOf } from './intake.js';
export type { Intake, OrderProblem } from './intake.js';
export { validateMap } from './validate-map.js';
export type { MapProblem, MapProblemCode } from './validate-map.js';

/** The Nations that still have Orders to submit in the current Phase. */
export function pendingNations(map: MapData, state: GameState): NationId[] {
  return pendingNationsOf(indexOf(map), state);
}
