import { describe, expect, it } from 'vitest';
import { adjudicate, initialState } from '../src/index.js';
import { orders, stateFrom } from '../src/testing.js';
import { tinyMap } from './fixtures/tiny-map.js';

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

  it('produces a next state that round-trips through JSON', () => {
    const state = stateFrom(tinyMap, 'red: A hom; blue: A far');
    const { nextState } = adjudicate(tinyMap, state, orders(state, 'A hom - mid'));
    expect(JSON.parse(JSON.stringify(nextState))).toEqual(nextState);
  });
});
