import { parseOrder } from './notation.js';
import { initialState } from './state.js';
import type { DislodgedUnit, GameState, MapData, Order, Unit } from './types.js';

export interface StateOptions {
  year?: number;
  season?: GameState['season'];
  phase?: GameState['phase'];
  /** Supply Center owners as text, for example "england: lon, lvp; france: par". */
  centers?: string;
  civilDisorder?: string[];
  /**
   * Units waiting to retreat, as text: "austria: A tri from ven, F adr from apu convoy". They
   * are not part of the board. Standing Units come from the main text.
   */
  dislodged?: string;
  /** Provinces left empty by a standoff, for a retreat Phase. */
  standoffs?: string[];
}

function sections(text: string): [string, string][] {
  return text
    .split(/[;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const colon = part.indexOf(':');
      if (colon < 0) throw new Error(`Expected "nation: ..." but got "${part}"`);
      return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
    });
}

function items(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Builds a state from text such as "england: F lon, A lvp; france: F bre". Supply Center
 * owners start as each Map's home owners unless `centers` says otherwise.
 */
export function stateFrom(map: MapData, text: string, options: StateOptions = {}): GameState {
  const state = initialState(map);
  const units: Unit[] = [];
  for (const [nation, list] of sections(text)) {
    for (const item of items(list)) {
      const order = parseOrder(`${item} H`, nation);
      const unit: Unit = { nation, type: order.unit.type, province: order.unit.province };
      if (order.unit.coast !== undefined) unit.coast = order.unit.coast;
      units.push(unit);
    }
  }
  const next: GameState = { ...state, units };
  if (options.year !== undefined) next.year = options.year;
  if (options.season !== undefined) next.season = options.season;
  if (options.phase !== undefined) next.phase = options.phase;
  if (options.civilDisorder !== undefined) next.civilDisorder = options.civilDisorder;
  if (options.standoffs !== undefined) next.standoffs = options.standoffs;
  if (options.dislodged !== undefined) {
    next.dislodged = [];
    for (const [nation, list] of sections(options.dislodged)) {
      for (const item of items(list)) {
        const match = /^(.*?)\s+from\s+([a-z0-9_]+)(\s+convoy)?$/i.exec(item);
        if (!match) throw new Error(`Expected "A prov from prov" but got "${item}"`);
        const order = parseOrder(`${match[1]} H`, nation);
        const unit: Unit = { nation, type: order.unit.type, province: order.unit.province };
        if (order.unit.coast !== undefined) unit.coast = order.unit.coast;
        const record: DislodgedUnit = { unit, from: match[2] as string };
        if (match[3]) record.byConvoy = true;
        next.dislodged.push(record);
      }
    }
  }
  if (options.centers !== undefined) {
    next.centers = {};
    for (const [nation, list] of sections(options.centers)) {
      for (const province of items(list)) next.centers[province] = nation;
    }
  }
  return next;
}

/**
 * Parses Orders in the short notation. Each line names its Nation after a colon prefix
 * ("england: build A lon"), or else the Nation is taken from the Unit standing on the
 * Province in `state` (including Units waiting to retreat).
 */
export function orders(state: GameState, ...lines: string[]): Order[] {
  return lines.map((line) => {
    const prefixed = /^([a-z_]+):\s*(.*)$/i.exec(line);
    if (prefixed) return parseOrder(prefixed[2] as string, prefixed[1] as string);
    const probe = parseOrder(line, '');
    const province = probe.unit.province;
    const waiting = state.dislodged.find((d) => d.unit.province === province)?.unit;
    const standing = state.units.find((u) => u.province === province);
    const holder = state.phase === 'retreats' ? (waiting ?? standing) : (standing ?? waiting);
    if (!holder) throw new Error(`No Unit on ${province} to take a Nation from, for "${line}"`);
    return parseOrder(line, holder.nation);
  });
}
