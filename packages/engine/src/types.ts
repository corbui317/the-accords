/** Identifier of a Nation, unique within a Map. */
export type NationId = string;
/** Identifier of a Province, unique within a Map. */
export type ProvinceId = string;
/** Name of one coast of a two-coast Province, for example "nc". */
export type Coast = string;

export type ProvinceKind = 'land' | 'sea' | 'coastal';
export type UnitType = 'army' | 'fleet';

export interface NationData {
  id: NationId;
  name: string;
  color: string;
}

export interface ProvinceData {
  id: ProvinceId;
  name: string;
  kind: ProvinceKind;
  supplyCenter?: boolean;
  /** The Nation that starts owning this Supply Center (and may build here). */
  home?: NationId;
  /** Present only on coastal Provinces that have two separate coasts. */
  coasts?: Coast[];
}

export interface StartingUnit {
  nation: NationId;
  type: UnitType;
  province: ProvinceId;
  coast?: Coast;
}

/**
 * A Map is plain data. Adjacencies are listed from each side, so that the validator can
 * report a one-sided entry. Fleet adjacency keys are a Province id, or "id/coast" for a
 * Province with two coasts.
 */
export interface MapData {
  id: string;
  name: string;
  /** The year a Game on this Map starts in. */
  firstYear: number;
  nations: NationData[];
  provinces: ProvinceData[];
  armyAdjacency: Record<ProvinceId, ProvinceId[]>;
  fleetAdjacency: Record<string, string[]>;
  startingUnits: StartingUnit[];
  /** Reference to the Map's artwork. Optional and empty until milestone 2. */
  art?: string;
}

/** A Unit standing in a Province. */
export interface Unit {
  nation: NationId;
  type: UnitType;
  province: ProvinceId;
  /** The coast a Fleet sits on, only in a two-coast Province. */
  coast?: Coast;
}

export interface DislodgedUnit {
  unit: Unit;
  /** The Province the successful attacker came from. */
  from: ProvinceId;
  /** True when the attacker travelled by Convoy, so `from` is not closed for retreat. */
  byConvoy?: boolean;
}

export type Season = 'spring' | 'autumn' | 'winter';
export type PhaseKind = 'orders' | 'retreats' | 'adjustments';

/** The whole state of a Game between Phases: plain, serialisable data. */
export interface GameState {
  year: number;
  season: Season;
  phase: PhaseKind;
  units: Unit[];
  /** Owner of each owned Supply Center. Neutral Supply Centers are absent. */
  supplyCenters: Record<ProvinceId, NationId>;
  /** Units waiting to retreat (retreat Phase only). */
  dislodged: DislodgedUnit[];
  /** Provinces left empty by a standoff in the last orders Phase. */
  standoffs: ProvinceId[];
  eliminated: NationId[];
  /** Nations whose Seat has no controller: their Units hold and they build nothing. */
  civilDisorder: NationId[];
  finished: boolean;
  winner?: NationId;
}

/** A Unit named inside an Order. The coast is only informative. */
export interface UnitRef {
  type: UnitType;
  province: ProvinceId;
  coast?: Coast;
}

export type Order =
  | { kind: 'hold'; nation: NationId; unit: UnitRef }
  | {
      kind: 'move';
      nation: NationId;
      unit: UnitRef;
      to: ProvinceId;
      toCoast?: Coast;
      viaConvoy?: boolean;
    }
  | {
      kind: 'support';
      nation: NationId;
      unit: UnitRef;
      target: UnitRef;
      /** The Province the supported Unit moves into. Absent: support to hold. */
      to?: ProvinceId;
    }
  | { kind: 'convoy'; nation: NationId; unit: UnitRef; target: UnitRef; to: ProvinceId }
  | { kind: 'retreat'; nation: NationId; unit: UnitRef; to: ProvinceId; toCoast?: Coast }
  | { kind: 'disband'; nation: NationId; unit: UnitRef }
  | { kind: 'build'; nation: NationId; unit: UnitRef };

export type Outcome =
  'succeeded' | 'bounced' | 'cut' | 'dislodged' | 'invalid' | 'failed' | 'disbanded';

export interface OrderResult {
  order: Order;
  outcome: Outcome;
  /** Human-readable explanation, always present unless the Order simply succeeded. */
  reason?: string;
  /** True when the game supplied this Order itself (a missing Order, an automatic disband). */
  implicit?: boolean;
}

export interface Destination {
  province: ProvinceId;
  coast?: Coast;
}

export interface DislodgedResult {
  unit: Unit;
  from: ProvinceId;
  byConvoy?: boolean;
  retreats: Destination[];
}

export interface Results {
  orders: OrderResult[];
  dislodged: DislodgedResult[];
  standoffs: ProvinceId[];
}

export interface Adjudication {
  results: Results;
  nextState: GameState;
}
