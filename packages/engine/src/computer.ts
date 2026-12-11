import { adjustment, checkOrders } from './intake.ts';
import { legalBuilds, legalOrders } from './legal.ts';
import { indexOf, type MapIndex } from './map-index.ts';
import type { GameState, MapData, NationId, Order, ProvinceId, Unit, UnitType } from './types.ts';

// The rule-only Computer player (ADR 0003). It sees only what any Player can see: the Map and the
// board (Units, Supply Center owners, Phase, dislodged Units), never another Nation's Orders. It
// picks only from the engine's legal Orders, so what it returns always passes Order intake.

/** Reserved for the deferred language-model negotiator: a nudge, never a command. */
export interface ComputerAdvice {
  /** Provinces this Nation is encouraged to move towards. */
  targets?: ProvinceId[];
}

type Rng = () => number;

function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A small seeded generator (mulberry32), mixed with the Phase so each Phase differs. */
function rngFor(seed: number, state: GameState, nation: NationId): Rng {
  let a = (seed ^ hashText(`${state.year}${state.season}${state.phase}${nation}`)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(list: T[], rng: Rng): T[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}

/** Moves from each Province to the nearest goal, for a kind of Unit. */
function distancesTo(
  ix: MapIndex,
  type: UnitType,
  goals: Iterable<ProvinceId>,
): Map<ProvinceId, number> {
  const dist = new Map<ProvinceId, number>();
  let frontier = [...goals];
  for (const goal of frontier) dist.set(goal, 0);
  for (let d = 1; frontier.length > 0; d++) {
    const next: ProvinceId[] = [];
    for (const place of frontier) {
      const around =
        type === 'army'
          ? ix.armyDestinations(place)
          : ix.fleetDestinations(place).map((x) => x.province);
      for (const other of around) {
        if (!dist.has(other)) {
          dist.set(other, d);
          next.push(other);
        }
      }
    }
    frontier = next;
  }
  return dist;
}

function distanceMaps(
  ix: MapIndex,
  goals: ProvinceId[],
): Record<UnitType, Map<ProvinceId, number>> {
  return { army: distancesTo(ix, 'army', goals), fleet: distancesTo(ix, 'fleet', goals) };
}

function canAttack(ix: MapIndex, unit: Unit, to: ProvinceId): boolean {
  return unit.type === 'army'
    ? ix.armyAdjacent(unit.province, to)
    : ix.fleetCanReach(unit.province, unit.coast, to);
}

/** The Orders the Computer would give a Nation in the current Phase (empty if it has none). */
export function computerOrders(
  map: MapData,
  state: GameState,
  nation: NationId,
  seed: number,
  advice: ComputerAdvice = {},
): Order[] {
  if (state.finished || state.eliminated.includes(nation) || state.civilDisorder.includes(nation)) {
    return [];
  }
  const ix = indexOf(map);
  const rng = rngFor(seed, state, nation);
  const planned =
    state.phase === 'orders'
      ? planMovement(ix, state, nation, rng, advice)
      : state.phase === 'retreats'
        ? planRetreats(ix, state, nation, rng)
        : planAdjustments(ix, state, nation, rng);
  const checked = checkOrders(map, state, nation, planned);
  if (checked.ok) return checked.orders;
  // Never reached while the planners pick from legal Orders; an empty list is still legal.
  return [];
}

interface Candidate {
  unit: Unit;
  order: Order;
  value: number;
  /** An attack on an occupied Province, which needs a supporter to be worth making. */
  needsSupport?: boolean;
}

function planMovement(
  ix: MapIndex,
  state: GameState,
  nation: NationId,
  rng: Rng,
  advice: ComputerAdvice,
): Order[] {
  const mine = state.units.filter((u) => u.nation === nation);
  const enemies = state.units.filter((u) => u.nation !== nation);
  const owner = (p: ProvinceId): NationId | undefined => state.supplyCenters[p];
  const isSupplyCenter = (p: ProvinceId): boolean => ix.province(p)?.supplyCenter === true;
  const occupant = (p: ProvinceId): Unit | undefined => state.units.find((u) => u.province === p);
  const legal = new Map<ProvinceId, Order[]>(
    mine.map((u) => [u.province, legalOrders(ix.map, state, u)]),
  );
  // Without Convoy Orders a Move must be between neighbouring Provinces.
  const moves = (u: Unit): (Order & { kind: 'move' })[] =>
    (legal.get(u.province) ?? []).filter(
      (o): o is Order & { kind: 'move' } =>
        o.kind === 'move' &&
        !o.viaConvoy &&
        (u.type === 'fleet' || ix.armyAdjacent(u.province, o.to)),
    );

  const goals = ix.map.provinces
    .filter((p) => p.supplyCenter && owner(p.id) !== nation)
    .map((p) => p.id);
  const toGoal = distanceMaps(ix, goals);
  const wanted = new Set(advice.targets ?? []);
  const autumn = state.season === 'autumn';

  const homesAtRisk = ix
    .homeSupplyCenters(nation)
    .filter((h) => owner(h) === nation && enemies.some((e) => canAttack(ix, e, h)));

  const candidates: Candidate[] = [];
  for (const unit of mine) {
    const here = unit.province;
    const hold = (legal.get(here) ?? []).find((o) => o.kind === 'hold');
    if (hold) {
      let value = 0;
      if (isSupplyCenter(here) && owner(here) !== nation) value = autumn ? 11 : 9;
      if (homesAtRisk.includes(here)) value = 1000;
      if (value > 0) candidates.push({ unit, order: hold, value });
    }
    const dist = toGoal[unit.type];
    for (const order of moves(unit)) {
      const to = order.to;
      const there = occupant(to);
      if (there?.nation === nation) continue;
      let value = 0;
      if (isSupplyCenter(to) && owner(to) !== nation) value += owner(to) === undefined ? 10 : 8;
      const before = dist.get(here);
      const after = dist.get(to);
      if (before !== undefined && after !== undefined) value += 2 * (before - after);
      if (wanted.has(to)) value += 3;
      if (homesAtRisk.includes(to) && !there) value = 500;
      if (there && !(isSupplyCenter(to) && value > 0)) continue;
      if (value > 0) candidates.push({ unit, order, value, needsSupport: there !== undefined });
    }
  }

  const chosen = new Map<ProvinceId, Order>();
  const claimed = new Set<ProvinceId>();
  const movesOf = (o: Order): boolean => o.kind === 'move';
  const free = (u: Unit): boolean => !chosen.has(u.province);
  const supporters = (c: Candidate): Order[] =>
    mine
      .filter((u) => u !== c.unit && free(u))
      .flatMap((u) => legal.get(u.province) ?? [])
      .filter(
        (o) =>
          o.kind === 'support' &&
          o.target.province === c.unit.province &&
          o.to === (c.order as { to: ProvinceId }).to,
      );

  // Greedy: best value first, a random tie-break, repeated until nothing more can be placed.
  const queue = shuffled(candidates, rng).sort((a, b) => b.value - a.value);
  for (let changed = true; changed;) {
    changed = false;
    for (const c of queue) {
      if (!free(c.unit)) continue;
      const target = movesOf(c.order) ? (c.order as { to: ProvinceId }).to : c.unit.province;
      if (claimed.has(target)) continue;
      const blocker = occupant(target);
      if (movesOf(c.order) && blocker && blocker.nation === nation && !chosen.has(target)) continue;
      if (c.needsSupport) {
        const help = shuffled(supporters(c), rng)[0];
        if (!help) continue;
        chosen.set(help.unit.province, help);
      }
      chosen.set(c.unit.province, c.order);
      claimed.add(target);
      changed = true;
    }
  }

  // Units left over support a good Move or a threatened Unit, else Hold.
  const decided = (p: ProvinceId): Order | undefined => chosen.get(p);
  for (const unit of shuffled(mine, rng)) {
    if (!free(unit)) continue;
    let best: { order: Order; value: number } | undefined;
    for (const order of legal.get(unit.province) ?? []) {
      if (order.kind !== 'support') continue;
      const target = decided(order.target.province);
      if (!target || target.kind === 'support') continue;
      let value = 0;
      if (order.to !== undefined) {
        if (target.kind !== 'move' || target.to !== order.to) continue;
        const contested =
          occupant(order.to) !== undefined ||
          enemies.some((e) => canAttack(ix, e, order.to as string));
        value = contested ? 4 : 0;
      } else if (target.kind === 'hold') {
        const p = order.target.province;
        value =
          enemies.some((e) => canAttack(ix, e, p)) && (isSupplyCenter(p) || owner(p) === nation)
            ? 3
            : 0;
      }
      if (value > (best?.value ?? 0) || (value > 0 && value === best?.value && rng() < 0.5)) {
        best = { order, value };
      }
    }
    const fallback = (legal.get(unit.province) ?? []).find((o) => o.kind === 'hold');
    const order = best?.order ?? fallback;
    if (order) chosen.set(unit.province, order);
  }
  return [...chosen.values()];
}

function planRetreats(ix: MapIndex, state: GameState, nation: NationId, rng: Rng): Order[] {
  const toHome = distanceMaps(ix, ix.homeSupplyCenters(nation));
  const taken = new Set<ProvinceId>();
  const orders: Order[] = [];
  for (const record of shuffled(
    state.dislodged.filter((d) => d.unit.nation === nation),
    rng,
  )) {
    const options = legalOrders(ix.map, state, record.unit);
    let best: { order: Order; value: number } | undefined;
    for (const order of options) {
      if (order.kind !== 'retreat' || taken.has(order.to)) continue;
      let value = -(toHome[record.unit.type].get(order.to) ?? 99);
      const supplyCenter =
        ix.province(order.to)?.supplyCenter && state.supplyCenters[order.to] !== nation;
      if (supplyCenter) value += 2;
      if (!best || value > best.value || (value === best.value && rng() < 0.5)) {
        best = { order, value };
      }
    }
    const order = best?.order ?? options.find((o) => o.kind === 'disband');
    if (!order) continue;
    if (order.kind === 'retreat') taken.add(order.to);
    orders.push(order);
  }
  return orders;
}

function planAdjustments(ix: MapIndex, state: GameState, nation: NationId, rng: Rng): Order[] {
  const delta = adjustment(state, nation);
  const mine = state.units.filter((u) => u.nation === nation);
  if (delta < 0) {
    const toHome = distanceMaps(ix, ix.homeSupplyCenters(nation));
    const far = (u: Unit): number => toHome[u.type].get(u.province) ?? Number.POSITIVE_INFINITY;
    return shuffled(mine, rng)
      .sort((a, b) => far(b) - far(a))
      .slice(0, -delta)
      .flatMap((u) => legalOrders(ix.map, state, u));
  }
  if (delta === 0) return [];
  const builds = legalBuilds(ix.map, state, nation);
  const sites = shuffled([...new Set(builds.map((b) => b.unit.province))], rng);
  const toGoal = distanceMaps(
    ix,
    ix.map.provinces
      .filter((p) => p.supplyCenter && state.supplyCenters[p.id] !== nation)
      .map((p) => p.id),
  );
  const reach = (site: ProvinceId): number => toGoal.army.get(site) ?? 99;
  sites.sort((a, b) => reach(a) - reach(b));
  let fleets = mine.filter((u) => u.type === 'fleet').length;
  let armies = mine.length - fleets;
  const orders: Order[] = [];
  for (const site of sites.slice(0, delta)) {
    const here = builds.filter((b) => b.unit.province === site);
    const ships = here.filter((b) => b.unit.type === 'fleet');
    const wantFleet = ships.length > 0 && fleets * 2 < armies;
    const pool = wantFleet ? ships : here.filter((b) => b.unit.type === 'army');
    const order = shuffled(pool, rng)[0];
    if (!order) continue;
    if (wantFleet) fleets++;
    else armies++;
    orders.push(order);
  }
  return orders;
}
