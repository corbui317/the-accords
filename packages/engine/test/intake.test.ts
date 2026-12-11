import { describe, expect, it } from 'vitest';
import { adjustment, checkOrders, legalFor, orderableUnits, unitKeyOf } from '../src/index.js';
import type { MapData } from '../src/index.js';
import { orders, stateFrom } from '../src/testing.js';
import { tinyMap } from './fixtures/tiny-map.js';

// Red has two home Supply Centers here, so Winter can offer two builds.
const map: MapData = {
  ...tinyMap,
  provinces: tinyMap.provinces.map((p) =>
    p.id === 'cst' ? { ...p, supplyCenter: true, home: 'red' } : p,
  ),
};

describe('Order intake', () => {
  it('offers the Units of one Nation and their legal Orders', () => {
    const state = stateFrom(map, 'red: A hom; blue: A far');
    expect(orderableUnits(state, 'red')).toEqual([
      { nation: 'red', type: 'army', province: 'hom' },
    ]);
    expect(legalFor(map, state, 'red').map((o) => o.kind)).toContain('move');
    expect(legalFor(map, state, 'red').every((o) => o.nation === 'red')).toBe(true);
  });

  it('accepts legal Orders and returns the engine copies', () => {
    const state = stateFrom(map, 'red: A hom');
    const result = checkOrders(map, state, 'red', orders(state, 'A hom - mid'));
    expect(result).toEqual({ ok: true, orders: orders(state, 'A hom - mid') });
  });

  it('refuses a second Order for the same Unit', () => {
    const state = stateFrom(map, 'red: A hom');
    const result = checkOrders(map, state, 'red', orders(state, 'A hom H', 'A hom - mid'));
    expect(result).toMatchObject({ ok: false, problems: [{ index: 1 }] });
    expect(unitKeyOf(orders(state, 'A hom H')[0]!)).toBe(
      unitKeyOf(orders(state, 'A hom - mid')[0]!),
    );
  });

  it('refuses Orders for another Nation or for a Unit that is not there', () => {
    const state = stateFrom(map, 'red: A hom; blue: A far');
    const result = checkOrders(map, state, 'red', [
      ...orders(state, 'blue: A far H'),
      ...orders(state, 'red: A mid H'),
    ]);
    expect(result).toMatchObject({ ok: false, problems: [{ index: 0 }, { index: 1 }] });
  });

  it('refuses malformed Orders and a list that is not a list', () => {
    const state = stateFrom(map, 'red: A hom');
    expect(checkOrders(map, state, 'red', [{ kind: 'dance' }])).toMatchObject({
      ok: false,
      problems: [{ index: 0, reason: 'That is not an Order' }],
    });
    expect(checkOrders(map, state, 'red', 'hold')).toMatchObject({
      ok: false,
      general: ['Orders must be a list'],
    });
  });

  it('gives a reason for every failing Order, not just the first', () => {
    const state = stateFrom(map, 'red: A hom');
    const bad = [...orders(state, 'red: A hom - far'), ...orders(state, 'red: A hom - bay')];
    const result = checkOrders(map, state, 'red', bad);
    expect(result).toMatchObject({ ok: false });
    expect(result.ok ? [] : result.problems.map((p) => p.index)).toEqual([0, 1]);
  });

  it('refuses everything once the Game is over', () => {
    const state = { ...stateFrom(map, 'red: A hom'), finished: true };
    expect(checkOrders(map, state, 'red', [])).toMatchObject({
      ok: false,
      general: ['The Game is over'],
    });
  });

  it('limits Winter builds to the Supply Centers beyond the Units', () => {
    const state = stateFrom(map, 'red: A mid', {
      phase: 'adjustments',
      season: 'autumn',
      supplyCenters: 'red: hom, cst',
    });
    expect(adjustment(state, 'red')).toBe(1);
    expect(checkOrders(map, state, 'red', orders(state, 'red: build A hom')).ok).toBe(true);
    const result = checkOrders(
      map,
      state,
      'red',
      orders(state, 'red: build A hom', 'red: build A cst'),
    );
    expect(result).toMatchObject({
      ok: false,
      problems: [],
      general: ['red may only build 1 Unit(s)'],
    });
  });

  it('limits Winter disbands to the Units beyond the Supply Centers', () => {
    const state = stateFrom(map, 'red: A hom, A mid', {
      phase: 'adjustments',
      season: 'autumn',
      supplyCenters: 'red: hom',
    });
    expect(adjustment(state, 'red')).toBe(-1);
    const result = checkOrders(map, state, 'red', orders(state, 'red: A hom D', 'red: A mid D'));
    expect(result).toMatchObject({ ok: false, general: ['red may only disband 1 Unit(s)'] });
  });
});
