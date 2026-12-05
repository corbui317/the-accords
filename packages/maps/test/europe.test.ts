import { describe, expect, it } from 'vitest';
import { initialState, validateMap } from '@accords/engine';
import { europe } from '../src/index.js';

describe('Europe Map', () => {
  it('passes the validator', () => {
    expect(validateMap(europe)).toEqual([]);
  });

  it('has 7 Nations', () => {
    expect(europe.nations.map((n) => n.id)).toEqual([
      'england',
      'france',
      'germany',
      'italy',
      'austria',
      'russia',
      'turkey',
    ]);
  });

  it('has 34 Supply Centers', () => {
    expect(europe.provinces.filter((p) => p.supplyCenter)).toHaveLength(34);
  });

  it('starts with 22 Units', () => {
    expect(europe.startingUnits).toHaveLength(22);
  });

  it('has three two-coast Provinces: Spain, St Petersburg and Bulgaria', () => {
    const twoCoast = europe.provinces.filter((p) => p.coasts && p.coasts.length === 2);
    expect(twoCoast.map((p) => p.id).sort()).toEqual(['bul', 'spa', 'stp']);
  });

  it('has 75 Provinces: 19 seas, 14 inland and 42 coastal', () => {
    const count = (kind: string) => europe.provinces.filter((p) => p.kind === kind).length;
    expect([europe.provinces.length, count('sea'), count('land'), count('coastal')]).toEqual([
      75, 19, 14, 42,
    ]);
  });

  it('gives the Fleets of St Petersburg a starting coast on the south', () => {
    expect(europe.startingUnits).toContainEqual({
      nation: 'russia',
      type: 'fleet',
      province: 'stp',
      coast: 'sc',
    });
  });

  it('has no art reference yet', () => {
    expect(europe.art ?? '').toBe('');
  });

  it('starts Spring of the first year with each Nation owning its home Supply Centers', () => {
    const state = initialState(europe);
    expect([state.year, state.season, state.phase]).toEqual([1901, 'spring', 'orders']);
    const owned = (nation: string) =>
      Object.entries(state.supplyCenters)
        .filter(([, owner]) => owner === nation)
        .map(([province]) => province)
        .sort();
    expect(owned('england')).toEqual(['edi', 'lon', 'lvp']);
    expect(owned('france')).toEqual(['bre', 'mar', 'par']);
    expect(owned('germany')).toEqual(['ber', 'kie', 'mun']);
    expect(owned('italy')).toEqual(['nap', 'rom', 'ven']);
    expect(owned('austria')).toEqual(['bud', 'tri', 'vie']);
    expect(owned('russia')).toEqual(['mos', 'sev', 'stp', 'war']);
    expect(owned('turkey')).toEqual(['ank', 'con', 'smy']);
    expect(Object.keys(state.supplyCenters)).toHaveLength(22);
  });
});
