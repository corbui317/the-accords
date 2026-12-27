import { describe, expect, it } from 'vitest';
import { initialState, validateMap } from '@accords/engine';
import { artCatalogue, catalogue, orrenmark, orrenmarkArt } from '../src/index.ts';

const { provinces, nations, startingUnits, armyAdjacency, fleetAdjacency } = orrenmark;
const homes = provinces.filter((p) => p.home);
const neutrals = provinces.filter((p) => p.supplyCenter && !p.home).map((p) => p.id);

/** Every Province within `moves` steps of `from`. */
function reach(from: string, graph: (id: string) => string[], moves = Infinity): Set<string> {
  const seen = new Set([from]);
  let edge = [from];
  for (let i = 0; i < moves && edge.length; i++) {
    edge = edge.flatMap(graph).filter((id) => !seen.has(id) && seen.add(id));
  }
  return seen;
}

describe('Orrenmark Map', () => {
  it('passes the validator', () => {
    expect(validateMap(orrenmark)).toEqual([]);
  });

  it('is in the catalogue with its drawing, after Europe, which stays the default', () => {
    expect(Object.keys(catalogue)).toEqual(['europe', 'orrenmark']);
    expect(catalogue.orrenmark).toBe(orrenmark);
    expect(artCatalogue.orrenmark).toBe(orrenmarkArt);
  });

  it('starts in Year 1 with 7 Nations', () => {
    expect(initialState(orrenmark).year).toBe(1);
    expect(nations.map((n) => n.name)).toEqual([
      'Norrholt',
      'Caldwen',
      'Skerrow',
      'Harrowmoor',
      'Aldermoor',
      'Solvane',
      'Merrovar',
    ]);
  });

  it('has 75 Provinces, 18 of them seas, and no two-coast Province', () => {
    expect(provinces).toHaveLength(75);
    expect(provinces.filter((p) => p.kind === 'sea')).toHaveLength(18);
    expect(provinces.filter((p) => p.coasts)).toEqual([]);
  });

  it('has 35 Supply Centers: 3 home ones per Nation, at least one coastal, and 14 neutral', () => {
    expect(provinces.filter((p) => p.supplyCenter)).toHaveLength(35);
    expect(neutrals).toHaveLength(14);
    for (const nation of nations) {
      const own = homes.filter((p) => p.home === nation.id);
      expect(own, nation.id).toHaveLength(3);
      expect(own.some((p) => p.kind === 'coastal')).toBe(true);
    }
  });

  it('puts one starting Unit on each home Supply Center', () => {
    expect(startingUnits.map((u) => u.province).sort()).toEqual(homes.map((p) => p.id).sort());
  });

  it('starts Skerrow with more Fleets than Armies, and an Army on the coast to Convoy', () => {
    const own = startingUnits.filter((u) => u.nation === 'skerrow');
    const armies = own.filter((u) => u.type === 'army');
    expect(own.length - armies.length).toBeGreaterThan(armies.length);
    expect(armies.map((u) => provinces.find((p) => p.id === u.province)?.kind)).toEqual([
      'coastal',
    ]);
  });

  it('joins all the seas', () => {
    const seas = provinces.filter((p) => p.kind === 'sea').map((p) => p.id);
    const bySea = (id: string) => (fleetAdjacency[id] ?? []).filter((to) => seas.includes(to));
    expect(reach(seas[0]!, bySea).size).toBe(seas.length);
  });

  it('can reach every Province', () => {
    const any = (id: string) => [...(armyAdjacency[id] ?? []), ...(fleetAdjacency[id] ?? [])];
    expect(reach(provinces[0]!.id, any).size).toBe(provinces.length);
  });

  const moves = (type: string) => (id: string) =>
    (type === 'army' ? armyAdjacency : fleetAdjacency)[id] ?? [];

  it("lets no starting Unit attack another Nation's home Supply Center on turn one", () => {
    for (const unit of startingUnits) {
      for (const to of moves(unit.type)(unit.province)) {
        const home = provinces.find((p) => p.id === to)?.home;
        expect(home ?? unit.nation, `${unit.province} to ${to}`).toBe(unit.nation);
      }
    }
  });

  it('puts two neutral Supply Centers within reach of each Nation in the first year', () => {
    for (const nation of nations) {
      // What each of its Units can reach in two moves.
      const reached = startingUnits
        .filter((u) => u.nation === nation.id)
        .map((u) => [...reach(u.province, moves(u.type), 2)].filter((id) => neutrals.includes(id)));
      const twoUnits = reached.some((first, i) =>
        reached.some((second, j) => i !== j && first.some((a) => second.some((b) => a !== b))),
      );
      expect(twoUnits, nation.id).toBe(true);
    }
  });
});
