import type { MapIndex } from './map-index.js';
import type { Coast, Order, ProvinceId, Unit } from './types.js';

const UNRESOLVED = 0;
const GUESSING = 1;
const RESOLVED = 2;

/** One Unit's Order, prepared for resolution. An impossible Order is kept as a Hold. */
export interface Entry {
  unit: Unit;
  order: Order;
  /** Set when the Order was impossible: the Unit holds, and this says why. */
  invalid?: string;
  /** True when the game made up a Hold for a Unit that had no Order. */
  implicit: boolean;
  kind: 'hold' | 'move' | 'support' | 'convoy';
  from: ProvinceId;
  nation: string;
  to?: ProvinceId;
  toCoast?: Coast;
  convoyed: boolean;
  target?: ProvinceId;
  supportTo?: ProvinceId;
  /** Set by the paradox rule: this convoyed Move fails and cannot cut Support. */
  paradoxFailed: boolean;
  state: number;
  resolution: boolean;
}

export type SupportStatus = 'given' | 'unmatched' | 'cut' | 'dislodged';

/**
 * Kruijswijk's guess-and-check resolver ("The Math of Adjudication"). Every Order is asked
 * "does this succeed?"; Orders that depend on each other in a cycle are settled by trying
 * both guesses, and by the circular-movement and paradox rules when neither guess is stable.
 */
export class Resolver {
  private readonly at = new Map<ProvinceId, Entry>();
  private readonly movesTo = new Map<ProvinceId, Entry[]>();
  private readonly convoys: Entry[];
  private readonly depList: Entry[] = [];
  private readonly stack: Entry[] = [];
  private readonly edges = new Map<Entry, Set<Entry>>();

  constructor(
    private readonly ix: MapIndex,
    readonly entries: Entry[],
  ) {
    for (const entry of entries) {
      this.at.set(entry.from, entry);
      if (entry.kind === 'move' && entry.to !== undefined) {
        const list = this.movesTo.get(entry.to) ?? [];
        list.push(entry);
        this.movesTo.set(entry.to, list);
      }
    }
    this.convoys = entries.filter((e) => e.kind === 'convoy');
  }

  // --- guess and check ---------------------------------------------------------------

  resolve(entry: Entry): boolean {
    const caller = this.stack[this.stack.length - 1];
    if (caller) {
      const set = this.edges.get(caller) ?? new Set<Entry>();
      set.add(entry);
      this.edges.set(caller, set);
    }
    if (entry.state === RESOLVED) return entry.resolution;
    if (entry.state === GUESSING) {
      this.depList.push(entry);
      return entry.resolution;
    }

    const old = this.depList.length;
    entry.resolution = false;
    entry.state = GUESSING;
    const first = this.evaluate(entry);
    if (this.depList.length === old) {
      entry.resolution = first;
      entry.state = RESOLVED;
      return first;
    }
    if (this.depList[old] !== entry) {
      // Depends on somebody else's guess: keep this result as a guess of its own, so that it
      // is settled together with that guess and not worked out again each time it is asked.
      this.depList.push(entry);
      entry.resolution = first;
      return first;
    }

    this.forget(old);
    entry.resolution = true;
    entry.state = GUESSING;
    const second = this.evaluate(entry);
    if (first === second) {
      this.forget(old);
      entry.resolution = first;
      entry.state = RESOLVED;
      return first;
    }
    this.forget(old);
    if (!this.backupRule(entry)) {
      // No rule applies (cannot happen with well-formed Orders): fail the Order.
      entry.resolution = false;
      entry.state = RESOLVED;
      return false;
    }
    return this.resolve(entry);
  }

  private forget(old: number): void {
    for (const dep of this.depList.slice(old)) dep.state = UNRESOLVED;
    this.depList.length = old;
  }

  private evaluate(entry: Entry): boolean {
    this.stack.push(entry);
    try {
      switch (entry.kind) {
        case 'move':
          return this.moveSucceeds(entry);
        case 'support':
          return this.supportStatus(entry) === 'given';
        case 'convoy':
          return !this.isDislodged(entry);
        case 'hold':
          return true;
      }
    } finally {
      this.stack.pop();
    }
  }

  /** The Orders that (transitively) depend on `entry` and that it depends on. */
  private cycleOf(entry: Entry): Entry[] {
    const reach = (from: Entry, next: (e: Entry) => Iterable<Entry>): Set<Entry> => {
      const seen = new Set<Entry>();
      const todo = [from];
      while (todo.length > 0) {
        const current = todo.pop() as Entry;
        for (const other of next(current)) {
          if (!seen.has(other)) {
            seen.add(other);
            todo.push(other);
          }
        }
      }
      return seen;
    };
    const forward = reach(entry, (e) => this.edges.get(e) ?? []);
    const reverse = new Map<Entry, Entry[]>();
    for (const [from, tos] of this.edges) {
      for (const to of tos) reverse.set(to, [...(reverse.get(to) ?? []), from]);
    }
    const backward = reach(entry, (e) => reverse.get(e) ?? []);
    return [entry, ...forward].filter(
      (e, i, all) => all.indexOf(e) === i && (e === entry || backward.has(e)),
    );
  }

  /** Circular movement succeeds; a convoy paradox makes the convoyed Move fail (Szykman). */
  private backupRule(entry: Entry): boolean {
    let changed = false;
    const cycle = this.cycleOf(entry);
    const convoyOrders = cycle.filter((e) => e.kind === 'convoy');
    if (convoyOrders.length === 0) {
      for (const e of cycle) {
        if (e.kind === 'move') {
          e.resolution = true;
          e.state = RESOLVED;
          changed = true;
        }
      }
    } else {
      for (const move of this.entries) {
        if (
          move.kind === 'move' &&
          move.convoyed &&
          convoyOrders.some((c) => this.serves(c, move))
        ) {
          move.paradoxFailed = true;
          move.resolution = false;
          move.state = RESOLVED;
          changed = true;
        }
      }
    }
    for (const e of cycle) if (e.state !== RESOLVED) e.state = UNRESOLVED;
    return changed;
  }

  // --- the rules ---------------------------------------------------------------------

  private serves(convoy: Entry, move: Entry): boolean {
    return convoy.target === move.from && convoy.to === move.to;
  }

  /** Whether a Move can get where it is going (always true unless it needs a Convoy). */
  pathOk(move: Entry): boolean {
    if (!move.convoyed) return true;
    if (move.paradoxFailed || move.to === undefined) return false;
    const fleets = new Map<ProvinceId, Entry>();
    for (const c of this.convoys) if (this.serves(c, move)) fleets.set(c.from, c);
    const goal = new Set(this.ix.adjacentSeas(move.to));
    const seen = new Set<ProvinceId>();
    const queue = this.ix.adjacentSeas(move.from).sort();
    while (queue.length > 0) {
      const sea = queue.shift() as ProvinceId;
      if (seen.has(sea)) continue;
      seen.add(sea);
      const convoy = fleets.get(sea);
      if (!convoy || !this.resolve(convoy)) continue;
      if (goal.has(sea)) return true;
      queue.push(...this.ix.adjacentSeas(sea).sort());
    }
    return false;
  }

  private isHeadToHead(move: Entry, other: Entry | undefined): other is Entry {
    return (
      other !== undefined &&
      other.kind === 'move' &&
      other.to === move.from &&
      !move.convoyed &&
      !other.convoyed
    );
  }

  private supportsFor(target: Entry, excludeNation?: string): number {
    let count = 0;
    for (const e of this.entries) {
      if (e.kind !== 'support' || e.target !== target.from) continue;
      if (e.supportTo !== target.to) continue;
      if (excludeNation !== undefined && e.nation === excludeNation) continue;
      if (this.resolve(e)) count++;
    }
    return count;
  }

  private attackStrength(move: Entry): number {
    if (!this.pathOk(move)) return 0;
    const defender = move.to === undefined ? undefined : this.at.get(move.to);
    if (!defender) return 1 + this.supportsFor(move);
    if (defender.kind === 'move' && !this.isHeadToHead(move, defender) && this.resolve(defender)) {
      return 1 + this.supportsFor(move);
    }
    if (defender.nation === move.nation) return 0;
    return 1 + this.supportsFor(move, defender.nation);
  }

  private defendStrength(move: Entry): number {
    return 1 + this.supportsFor(move);
  }

  private preventStrength(move: Entry): number {
    if (!this.pathOk(move)) return 0;
    const opposite = move.to === undefined ? undefined : this.at.get(move.to);
    if (this.isHeadToHead(move, opposite) && this.resolve(opposite)) return 0;
    return 1 + this.supportsFor(move);
  }

  private holdStrength(province: ProvinceId): number {
    const unit = this.at.get(province);
    if (!unit) return 0;
    if (unit.kind === 'move') return this.resolve(unit) ? 0 : 1;
    let count = 0;
    for (const e of this.entries) {
      if (e.kind === 'support' && e.target === province && e.supportTo === undefined) {
        if (this.resolve(e)) count++;
      }
    }
    return 1 + count;
  }

  private moveSucceeds(move: Entry): boolean {
    if (move.to === undefined || !this.pathOk(move)) return false;
    const attack = this.attackStrength(move);
    const opposite = this.at.get(move.to);
    const needed = this.isHeadToHead(move, opposite)
      ? this.defendStrength(opposite)
      : this.holdStrength(move.to);
    if (attack <= needed) return false;
    for (const rival of this.movesTo.get(move.to) ?? []) {
      if (rival !== move && attack <= this.preventStrength(rival)) return false;
    }
    return true;
  }

  /** The Move that dislodges this Unit, if any (the Unit is assumed not to have left). */
  dislodgedBy(entry: Entry): Entry | undefined {
    return (this.movesTo.get(entry.from) ?? []).find((m) => this.resolve(m));
  }

  isDislodged(entry: Entry): boolean {
    return this.dislodgedBy(entry) !== undefined;
  }

  /** Whether the Unit has been dislodged: it did not leave and a Move into it succeeded. */
  isDislodgedFinally(entry: Entry): boolean {
    if (entry.kind === 'move' && this.resolve(entry)) return false;
    return this.isDislodged(entry);
  }

  supportMatches(support: Entry): boolean {
    if (support.target === undefined) return false;
    const supported = this.at.get(support.target);
    if (!supported) return false;
    return support.supportTo === undefined
      ? supported.kind !== 'move'
      : supported.kind === 'move' && supported.to === support.supportTo;
  }

  supportStatus(support: Entry): SupportStatus {
    if (!this.supportMatches(support)) return 'unmatched';
    for (const attacker of this.movesTo.get(support.from) ?? []) {
      if (attacker.nation === support.nation) continue;
      if (support.supportTo !== undefined && attacker.from === support.supportTo) continue;
      if (this.pathOk(attacker)) return 'cut';
    }
    if (this.isDislodged(support)) return 'dislodged';
    return 'given';
  }
}
