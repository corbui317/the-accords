import { describe, expect, it } from 'vitest';
import { play } from './helpers.ts';

describe('DATC 6.B coastal issues', () => {
  it('6.B.1 a Move to a two-coast Province with both coasts reachable must name a coast', () => {
    const r = play('france: F por', ['F por - spa']);
    expect(r.outcome('F por - spa')).toBe('invalid');
    expect(r.reason('F por - spa')).toMatch(/two coasts/);
    expect(r.at('por')).toBe('F por');
  });

  it('6.B.2 a Move needs no coast when only one coast is reachable', () => {
    const r = play('france: F gas', ['F gas - spa']);
    expect(r.outcome('F gas - spa')).toBe('succeeded');
    expect(r.at('spa/nc')).toBe('F spa/nc');
  });

  it('6.B.3 a Move naming a coast that cannot be reached is invalid', () => {
    const r = play('france: F gas', ['F gas - spa/sc']);
    expect(r.outcome('F gas - spa/sc')).toBe('invalid');
    expect(r.at('gas')).toBe('F gas');
  });

  it('6.B.4 Support into a Province is allowed from a coast that reaches only the other coast', () => {
    const r = play('france: F gas, F mar; italy: F wes', [
      'F gas - spa/nc',
      'F mar S F gas - spa/nc',
      'F wes - spa/sc',
    ]);
    expect(r.outcome('F mar S F gas - spa/nc')).toBe('succeeded');
    expect(r.at('spa/nc')).toBe('F spa/nc');
    expect(r.at('wes')).toBe('F wes');
  });

  it('6.B.5 Support from a coast that cannot reach the target Province is invalid', () => {
    const r = play('france: F mar, F spa/nc; italy: F gol', [
      'F mar - gol',
      'F spa/nc S F mar - gol',
      'F gol H',
    ]);
    expect(r.outcome('F spa/nc S F mar - gol')).toBe('invalid');
    expect(r.at('gol')).toBe('F gol');
    expect(r.at('mar')).toBe('F mar');
  });

  it('6.B.6 an attack on the other coast cuts Support', () => {
    const r = play('england: F iri, F nao; france: F spa/nc, F mao; italy: F gol', [
      'F iri S F nao - mao',
      'F nao - mao',
      'F spa/nc S F mao',
      'F mao H',
      'F gol - spa/sc',
    ]);
    expect(r.outcome('F spa/nc S F mao')).toBe('cut');
    expect(r.at('mao')).toBe('F mao');
    expect(r.nationAt('mao')).toBe('england');
    expect(r.dislodged()).toEqual(['mao']);
  });

  it('6.B.7 Support with an unspecified coast is the same as with a named one', () => {
    const r = play('france: F por, F mao; italy: F gol, F wes', [
      'F por S F mao - spa',
      'F mao - spa/nc',
      'F gol S F wes - spa/sc',
      'F wes - spa/sc',
    ]);
    expect(r.at('mao')).toBe('F mao');
    expect(r.at('wes')).toBe('F wes');
    expect(r.at('spa/nc')).toBeUndefined();
    expect(r.at('spa/sc')).toBeUndefined();
  });

  it('6.B.8 Support naming no coast still supports when only one coast is possible', () => {
    const r = play('france: F por, F gas; italy: F gol, F wes', [
      'F por S F gas - spa',
      'F gas - spa/nc',
      'F gol S F wes - spa/sc',
      'F wes - spa/sc',
    ]);
    expect(r.outcome('F por S F gas - spa')).toBe('succeeded');
    expect(r.at('gas')).toBe('F gas');
    expect(r.at('wes')).toBe('F wes');
  });

  it('6.B.9 Support naming the wrong coast still counts, because Support ignores the coast', () => {
    const r = play('france: F por, F mao; italy: F gol, F wes', [
      'F por S F mao - spa/nc',
      'F mao - spa/sc',
      'F gol S F wes - spa/sc',
      'F wes - spa/sc',
    ]);
    expect(r.outcome('F por S F mao - spa')).toBe('succeeded');
    expect(r.at('mao')).toBe('F mao');
    expect(r.at('wes')).toBe('F wes');
  });

  it('6.B.10 the coast named for the ordered Unit is ignored: the Unit moves from its true coast', () => {
    const r = play('france: F spa/sc', ['F spa/nc - gol']);
    expect(r.outcome('F spa/nc - gol')).toBe('succeeded');
    expect(r.at('gol')).toBe('F gol');
  });

  it('6.B.11 a Fleet cannot be ordered onto the other coast to leave from it', () => {
    const r = play('france: F spa/nc', ['F spa/sc - gol']);
    expect(r.outcome('F spa/sc - gol')).toBe('invalid');
    expect(r.at('spa/nc')).toBe('F spa/nc');
  });

  it('6.B.12 an Army ordered with a coast simply moves', () => {
    const r = play('france: A gas', ['A gas - spa/nc']);
    expect(r.outcome('A gas - spa/nc')).toBe('succeeded');
    expect(r.at('spa')).toBe('A spa');
  });

  it('6.B.13 a Fleet cannot crawl between coasts of a Province by swapping places', () => {
    const r = play('turkey: F bul/sc, F con', ['F bul/sc - con', 'F con - bul/ec']);
    expect(r.at('bul/sc')).toBe('F bul/sc');
    expect(r.at('con')).toBe('F con');
    expect(r.outcome('F con - bul/ec')).toBe('bounced');
  });
});
