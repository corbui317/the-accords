import { describe, expect, it } from 'vitest';
import { play } from './helpers.js';

describe('DATC 6.C circular movement', () => {
  it('6.C.1 three Units moving in a circle all move', () => {
    const r = play('turkey: F ank, A con, A smy', ['F ank - con', 'A con - smy', 'A smy - ank']);
    expect([r.at('con'), r.at('smy'), r.at('ank')]).toEqual(['F con', 'A smy', 'A ank']);
  });

  it('6.C.2 a circle with a Support still moves', () => {
    const r = play('turkey: F ank, A con, A smy, A bul', [
      'F ank - con',
      'A con - smy',
      'A smy - ank',
      'A bul S F ank - con',
    ]);
    expect([r.at('con'), r.at('smy'), r.at('ank')]).toEqual(['F con', 'A smy', 'A ank']);
    expect(r.outcome('F ank - con')).toBe('succeeded');
  });

  it('6.C.3 an outside Unit that bounces one of the circle stops the whole circle', () => {
    const r = play('turkey: F ank, A con, A smy, A bul', [
      'F ank - con',
      'A con - smy',
      'A smy - ank',
      'A bul - con',
    ]);
    expect([r.at('ank'), r.at('con'), r.at('smy'), r.at('bul')]).toEqual([
      'F ank',
      'A con',
      'A smy',
      'A bul',
    ]);
  });

  it.todo(
    '6.C.4 a circular movement with an attacked convoy (needs Convoys: see 6.C in the convoy tests)',
  );
});
