import { describe, expect, it } from 'vitest';
import { play } from './helpers.ts';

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

  it('6.C.4 a circular movement through an attacked convoy still moves', () => {
    const r = play('austria: A tri, A ser; turkey: A bul, F aeg, F ion, F adr; italy: F nap', [
      'A tri - ser',
      'A ser - bul',
      'A bul - tri',
      'F aeg C A bul - tri',
      'F ion C A bul - tri',
      'F adr C A bul - tri',
      'F nap - ion',
    ]);
    expect(r.outcome('F nap - ion')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(['tri', 'ser', 'bul', 'aeg', 'ion', 'adr', 'nap'].map((p) => r.at(p))).toEqual([
      'A tri',
      'A ser',
      'A bul',
      'F aeg',
      'F ion',
      'F adr',
      'F nap',
    ]);
    expect([r.nationAt('tri'), r.nationAt('ser'), r.nationAt('bul')]).toEqual([
      'turkey',
      'austria',
      'austria',
    ]);
  });

  it('6.C.5 a circular movement is disrupted when its convoy is dislodged', () => {
    const r = play(
      'austria: A tri, A ser; turkey: A bul, F aeg, F ion, F adr; italy: F nap, F tun',
      [
        'A tri - ser',
        'A ser - bul',
        'A bul - tri',
        'F aeg C A bul - tri',
        'F ion C A bul - tri',
        'F adr C A bul - tri',
        'F nap - ion',
        'F tun S F nap - ion',
      ],
    );
    expect(r.dislodged()).toEqual(['ion']);
    expect(r.outcome('A bul - tri')).toBe('failed');
    expect(['tri', 'ser', 'bul', 'aeg', 'adr', 'tun'].map((p) => r.at(p))).toEqual([
      'A tri',
      'A ser',
      'A bul',
      'F aeg',
      'F adr',
      'F tun',
    ]);
    expect([r.nationAt('tri'), r.nationAt('ser'), r.nationAt('bul'), r.nationAt('ion')]).toEqual([
      'austria',
      'austria',
      'turkey',
      'italy',
    ]);
  });

  it('6.C.6 two Armies swap places with a convoy each', () => {
    const r = play('england: F nth, A lon; france: F eng, A bel', [
      'F nth C A lon - bel',
      'A lon - bel',
      'F eng C A bel - lon',
      'A bel - lon',
    ]);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect(r.outcome('A bel - lon')).toBe('succeeded');
    expect([r.at('bel'), r.nationAt('bel'), r.at('lon'), r.nationAt('lon')]).toEqual([
      'A bel',
      'england',
      'A lon',
      'france',
    ]);
  });

  it('6.C.7 a disrupted swap of two convoyed Armies', () => {
    const r = play('england: F nth, A lon; france: F eng, A bel, A bur', [
      'F nth C A lon - bel',
      'A lon - bel',
      'F eng C A bel - lon',
      'A bel - lon',
      'A bur - bel',
    ]);
    expect(r.outcome('A lon - bel')).toBe('bounced');
    expect(r.outcome('A bur - bel')).toBe('bounced');
    expect([r.nationAt('lon'), r.nationAt('bel'), r.nationAt('bur')]).toEqual([
      'england',
      'france',
      'france',
    ]);
    expect(r.dislodged()).toEqual([]);
  });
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
