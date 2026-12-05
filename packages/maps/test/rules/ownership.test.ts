import { describe, expect, it } from 'vitest';
import { play } from './datc/helpers.js';

describe('Supply Center ownership', () => {
  it('does not change after Spring orders', () => {
    const r = play('france: A par, A mar', ['A mar - spa'], { season: 'spring' });
    expect(r.at('spa')).toBe('A spa');
    expect(r.nextState.supplyCenters['spa']).toBeUndefined();
    expect(r.nextState.supplyCenters['mar']).toBe('france');
    expect(r.nextState.season).toBe('autumn');
  });

  it('changes at the end of Autumn for each Supply Center a Unit occupies', () => {
    const r = play('france: A par, A mar', ['A mar - spa'], { season: 'autumn' });
    expect(r.nextState.supplyCenters['spa']).toBe('france');
    expect(r.nextState.supplyCenters['mar']).toBe('france');
  });

  it('keeps a Supply Center owned while it stands empty', () => {
    const r = play('france: A par, A mar', ['A mar - gas'], { season: 'autumn' });
    expect(r.nextState.supplyCenters['mar']).toBe('france');
  });

  it('gives a Supply Center to another Nation that occupies it at the end of Autumn', () => {
    const r = play('france: A mar; italy: A pie', ['A mar - spa', 'A pie - mar'], {
      season: 'autumn',
    });
    expect(r.nextState.supplyCenters['mar']).toBe('italy');
    expect(r.nextState.supplyCenters['spa']).toBe('france');
  });

  it('counts a Unit that retreated onto a Supply Center in Autumn', () => {
    const r = play('austria: A tri; italy: A ven, A tyl', ['A ven - tri', 'A tyl S A ven - tri'], {
      season: 'autumn',
    });
    expect(r.nextState.phase).toBe('retreats');
    expect(r.nextState.supplyCenters['tri']).toBe('austria');
  });

  it('moves on to Winter adjustments after Autumn when a Nation has a build or a disband', () => {
    const r = play('france: A par, A mar', ['A mar - spa'], { season: 'autumn' });
    expect(r.nextState).toMatchObject({ season: 'winter', phase: 'adjustments', year: 1901 });
  });
});
