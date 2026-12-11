import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate } from '@accords/engine';
import { orders, stateFrom } from '@accords/engine/testing';
import { play } from './datc/helpers.ts';

describe('RULEBOOK 6 Strength', () => {
  it('gives a Unit strength 1 plus one for each successful Support', () => {
    const r = play('france: A bur, A ruh, A tyl; germany: A mun', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A tyl S A bur - mun',
      'A mun H',
    ]);
    expect(r.nationAt('mun')).toBe('france');
    expect(r.dislodged()).toEqual(['mun']);
  });
});

describe('RULEBOOK 6 Moving in', () => {
  it('needs strictly more strength than the defender', () => {
    const r = play('france: A bur, A ruh; germany: A mun, A boh', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A mun H',
      'A boh S A mun',
    ]);
    expect(r.nationAt('mun')).toBe('germany');
    expect(r.outcome('A bur - mun')).toBe('bounced');
  });

  it('needs more strength than every other Unit trying to enter', () => {
    const r = play('france: A ruh, A bel; germany: A kie', [
      'A ruh - hol',
      'A bel S A ruh - hol',
      'A kie - hol',
    ]);
    expect(r.nationAt('hol')).toBe('france');
  });

  it('makes equal strength a standoff where everyone stays', () => {
    const r = play('france: A bur; germany: A mun', ['A bur - ruh', 'A mun - ruh']);
    expect(r.at('ruh')).toBeUndefined();
    expect([r.at('bur'), r.at('mun')]).toEqual(['A bur', 'A mun']);
    expect(r.standoffs()).toEqual(['ruh']);
  });

  it('lets a Unit that bounced be dislodged afterwards, since it only stayed', () => {
    const r = play('france: A bur; germany: A mun, A kie, A bel', [
      'A bur - ruh',
      'A mun - bur',
      'A bel S A mun - bur',
      'A kie - ruh',
    ]);
    expect(r.nationAt('bur')).toBe('germany');
    expect(r.dislodged()).toEqual(['bur']);
  });
});

describe('RULEBOOK 6 Dislodging', () => {
  it('dislodges the defender of the Province that a stronger Move enters', () => {
    const r = play('france: A bur, A ruh; germany: A mun', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A mun H',
    ]);
    expect(r.results.dislodged).toEqual([
      expect.objectContaining({ from: 'bur', unit: expect.objectContaining({ province: 'mun' }) }),
    ]);
    expect(r.outcome('A mun H')).toBe('dislodged');
    expect(r.nextState.units.some((u) => u.nation === 'germany')).toBe(false);
  });
});

describe('RULEBOOK 6 Cutting support', () => {
  it('cuts Support when the supporter is attacked from another Province', () => {
    const r = play('france: A bur, A ruh; germany: A mun, A kie', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A kie - ruh',
      'A mun H',
    ]);
    expect(r.outcome('A ruh S A bur - mun')).toBe('cut');
    expect(r.nationAt('mun')).toBe('germany');
  });

  it('does not cut Support when the attack comes from the Province supported into', () => {
    const r = play('france: A bur, A ruh; germany: A mun', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A mun - ruh',
    ]);
    expect(r.outcome('A ruh S A bur - mun')).toBe('succeeded');
    expect(r.nationAt('mun')).toBe('france');
  });

  it('cuts Support when the supporter is dislodged, even by the Province supported into', () => {
    const r = play('france: A bur, A ruh; germany: A mun, A kie', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A mun - ruh',
      'A kie S A mun - ruh',
    ]);
    expect(r.outcome('A ruh S A bur - mun')).toBe('dislodged');
    expect(r.nationAt('ruh')).toBe('germany');
  });

  it('cuts Support even when the cutting attack fails', () => {
    const r = play('france: A bur, A ruh, A bel; germany: A mun, A kie', [
      'A bur - mun',
      'A ruh S A bur - mun',
      'A bel S A ruh',
      'A kie - ruh',
      'A mun H',
    ]);
    expect(r.outcome('A kie - ruh')).toBe('bounced');
    expect(r.outcome('A ruh S A bur - mun')).toBe('cut');
  });
});

describe('RULEBOOK 6 No friendly fire', () => {
  it('never lets a Nation dislodge its own Unit', () => {
    const r = play('france: A bur, A par, A mar', [
      'A bur H',
      'A par - bur',
      'A mar S A par - bur',
    ]);
    expect(r.at('bur')).toBe('A bur');
    expect(r.at('par')).toBe('A par');
  });

  it('ignores Support that a Nation gives to someone else attacking its own Unit', () => {
    const r = play('france: A bur, A par; germany: A mun', [
      'A bur H',
      'A par S A mun - bur',
      'A mun - bur',
    ]);
    expect(r.at('bur')).toBe('A bur');
    expect(r.dislodged()).toEqual([]);
  });
});

describe('RULEBOOK 6 No swapping', () => {
  it('gives the stronger of two Units that move into each other the Province', () => {
    const r = play('france: A bur, A ruh; germany: A mun', [
      'A bur - mun',
      'A mun - bur',
      'A ruh S A bur - mun',
    ]);
    expect(r.nationAt('mun')).toBe('france');
    expect(r.dislodged()).toEqual(['mun']);
  });

  it('keeps both in place when equally strong', () => {
    const r = play('france: A bur; germany: A mun', ['A bur - mun', 'A mun - bur']);
    expect([r.at('bur'), r.at('mun')]).toEqual(['A bur', 'A mun']);
  });
});

describe('RULEBOOK 6 Circles', () => {
  it('lets Units move around a closed loop of three', () => {
    const r = play('france: A bur; germany: A mun, A ruh', [
      'A bur - mun',
      'A mun - ruh',
      'A ruh - bur',
    ]);
    expect([r.nationAt('mun'), r.nationAt('ruh'), r.nationAt('bur')]).toEqual([
      'france',
      'germany',
      'germany',
    ]);
    expect(r.results.orders.every((o) => o.outcome === 'succeeded')).toBe(true);
  });

  it('lets Units move around a closed loop of four', () => {
    const r = play('france: A bur; germany: A mun, A kie, A ruh', [
      'A bur - mun',
      'A mun - kie',
      'A kie - ruh',
      'A ruh - bur',
    ]);
    expect(r.results.orders.every((o) => o.outcome === 'succeeded')).toBe(true);
    expect(r.nationAt('mun')).toBe('france');
  });
});

describe('Determinism', () => {
  it('gives the same results whatever the order of the Order list', () => {
    const state = stateFrom(europe, 'russia: F con, F bla; turkey: F ank, A smy, A arm');
    const lines = [
      'F con S F bla - ank',
      'F bla - ank',
      'F ank - con',
      'A smy S F ank - con',
      'A arm - ank',
    ];
    const all = orders(state, ...lines);
    const reference = JSON.stringify(adjudicate(europe, state, all).nextState);
    const referenceOutcomes = (list: typeof all) =>
      adjudicate(europe, state, list)
        .results.orders.map((o) => `${JSON.stringify(o.order)}=${o.outcome}`)
        .sort();
    const expected = referenceOutcomes(all);
    for (let shift = 1; shift < all.length; shift++) {
      const rotated = [...all.slice(shift), ...all.slice(0, shift)];
      expect(JSON.stringify(adjudicate(europe, state, rotated).nextState)).toBe(reference);
      expect(referenceOutcomes(rotated)).toEqual(expected);
      const reversed = [...rotated].reverse();
      expect(JSON.stringify(adjudicate(europe, state, reversed).nextState)).toBe(reference);
    }
  });

  it('does not change its input', () => {
    const state = stateFrom(europe, 'france: A par');
    const before = JSON.stringify(state);
    adjudicate(europe, state, orders(state, 'A par - bur'));
    expect(JSON.stringify(state)).toBe(before);
  });
});
