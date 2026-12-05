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

describe('Long cycles', () => {
  it('keeps a Move that bounced off a circular movement bounced', () => {
    // Russia's Army is settled as bounced; the circle settled by the backup rule must not
    // turn that into a success.
    const r = play('turkey: F ank, A con, A smy, F bla; russia: A arm', [
      'F ank - con',
      'A con - smy',
      'A smy - ank',
      'F bla S A smy - ank',
      'A arm - ank',
    ]);
    expect(r.outcome('A arm - ank')).toBe('bounced');
    expect([r.at('con'), r.at('smy'), r.at('ank'), r.at('arm')]).toEqual([
      'F con',
      'A smy',
      'A ank',
      'A arm',
    ]);
  });

  it('settles a circle of 46 Armies around the whole Map quickly', () => {
    // Every Move asks about the next one twice (attack and hold strength), so working out an
    // Order again each time it is asked during a guess would take exponential time.
    const circle = (
      'vie boh gal bud ser gre alb tri ven apu nap rom tus pie mar bur gas par bre pic bel ruh ' +
      'hol kie den swe fin nwy stp lvn mos sev arm syr smy ank con bul rum ukr war sil pru ber mun tyl'
    ).split(' ');
    const moves = circle.map((p, i) => `A ${p} - ${circle[(i + 1) % circle.length]}`);
    const start = performance.now();
    const r = play(`russia: ${circle.map((p) => `A ${p}`).join(', ')}`, moves);
    expect(performance.now() - start).toBeLessThan(100);
    for (const move of moves) expect(r.outcome(move), move).toBe('succeeded');
  });
});
