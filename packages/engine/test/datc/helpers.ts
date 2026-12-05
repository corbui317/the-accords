import { europe } from '@accords/maps';
import {
  adjudicate,
  formatOrder,
  parseOrder,
  type GameState,
  type Outcome,
} from '../../src/index.js';
import { orders, stateFrom, type StateOptions } from '../../src/testing.js';

/** Plays one Phase on the Europe Map from a text setup and Orders in the short notation. */
export function play(setup: string, lines: string[], options: StateOptions = {}) {
  const state = stateFrom(europe, setup, options);
  return playFrom(state, lines);
}

export function playFrom(state: GameState, lines: string[]) {
  const { results, nextState } = adjudicate(europe, state, orders(state, ...lines));
  const text = (line: string): string =>
    formatOrder(parseOrder(line.replace(/^[a-z_]+:\s*/i, ''), ''));
  const find = (line: string) => {
    const wanted = text(line);
    const hits = results.orders.filter((r) => formatOrder(r.order) === wanted);
    if (hits.length !== 1)
      throw new Error(`Expected one result for "${line}", found ${hits.length}`);
    return hits[0]!;
  };
  return {
    results,
    nextState,
    /** The Unit standing on a Province after the Phase, as "A par" or "F stp/sc". */
    at(place: string): string | undefined {
      const [province, coast] = place.split('/');
      const unit = nextState.units.find(
        (u) => u.province === province && (coast === undefined || u.coast === coast),
      );
      if (!unit) return undefined;
      return `${unit.type === 'army' ? 'A' : 'F'} ${province}${unit.coast ? `/${unit.coast}` : ''}`;
    },
    nationAt(province: string): string | undefined {
      return nextState.units.find((u) => u.province === province)?.nation;
    },
    outcome(line: string): Outcome {
      return find(line).outcome;
    },
    reason(line: string): string | undefined {
      return find(line).reason;
    },
    /** Provinces the dislodged Units were standing on, sorted. */
    dislodged(): string[] {
      return results.dislodged.map((d) => d.unit.province).sort();
    },
    standoffs(): string[] {
      return results.standoffs;
    },
  };
}
