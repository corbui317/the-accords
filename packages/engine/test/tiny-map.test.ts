import { describe, expect, it } from 'vitest';
import { adjudicate, formatDate, initialState } from '../src/index.ts';
import { orders, stateFrom } from '../src/testing.ts';
import { tinyMap } from './fixtures/tiny-map.ts';

describe('Tracer bullet on the tiny Map', () => {
  it('starts in Spring of the first year with the starting Units and home centers', () => {
    const state = initialState(tinyMap);
    expect(state.season).toBe('spring');
    expect(state.phase).toBe('orders');
    expect(state.units).toEqual([
      { nation: 'red', type: 'army', province: 'hom' },
      { nation: 'blue', type: 'army', province: 'far' },
    ]);
    expect(state.supplyCenters).toEqual({ hom: 'red', far: 'blue' });
  });

  it('keeps a Unit in place when it holds', () => {
    const state = stateFrom(tinyMap, 'red: A hom');
    const { nextState } = adjudicate(tinyMap, state, orders(state, 'A hom H'));
    expect(nextState.units).toEqual([{ nation: 'red', type: 'army', province: 'hom' }]);
  });

  it('moves a Unit through an uncontested Move', () => {
    const state = stateFrom(tinyMap, 'red: A hom');
    const { results, nextState } = adjudicate(tinyMap, state, orders(state, 'A hom - mid'));
    expect(nextState.units).toEqual([{ nation: 'red', type: 'army', province: 'mid' }]);
    expect(results.orders.map((r) => r.outcome)).toEqual(['succeeded']);
  });

  it('holds a Unit that has no Order', () => {
    const state = stateFrom(tinyMap, 'red: A hom; blue: A far');
    const { results, nextState } = adjudicate(tinyMap, state, orders(state, 'A hom - mid'));
    expect(nextState.units).toContainEqual({ nation: 'blue', type: 'army', province: 'far' });
    const implicit = results.orders.find((r) => r.implicit);
    expect(implicit?.order).toMatchObject({ kind: 'hold', unit: { province: 'far' } });
  });

  it('advances the calendar from Spring to Autumn', () => {
    const state = stateFrom(tinyMap, 'red: A hom');
    const { nextState } = adjudicate(tinyMap, state, []);
    expect([nextState.year, nextState.season, nextState.phase]).toEqual([1901, 'autumn', 'orders']);
  });

  it("starts in the Map's first year and moves to the next one after Winter", () => {
    // A fourth Supply Center, so taking Midland is a build and not a Solo Victory.
    const map = {
      ...tinyMap,
      firstYear: 1,
      provinces: tinyMap.provinces.map((p) => (p.id === 'cst' ? { ...p, supplyCenter: true } : p)),
    };
    let state = initialState(map);
    expect([state.year, state.season]).toEqual([1, 'spring']);
    state = adjudicate(map, state, orders(state, 'A hom - mid')).nextState;
    state = adjudicate(map, state, []).nextState;
    expect([state.year, state.season]).toEqual([1, 'winter']);
    state = adjudicate(map, state, []).nextState;
    expect([state.year, state.season]).toEqual([2, 'spring']);
  });

  it('names a low year as "Year 1" and a calendar year plainly', () => {
    expect(formatDate('spring', 1)).toBe('Spring, Year 1');
    expect(formatDate('winter', 12)).toBe('Winter, Year 12');
    expect(formatDate('spring', 1901)).toBe('Spring 1901');
    expect(formatDate('autumn', 1902)).toBe('Autumn 1902');
  });

  it('produces a next state that round-trips through JSON', () => {
    const state = stateFrom(tinyMap, 'red: A hom; blue: A far');
    const { nextState } = adjudicate(tinyMap, state, orders(state, 'A hom - mid'));
    expect(JSON.parse(JSON.stringify(nextState))).toEqual(nextState);
  });
});
