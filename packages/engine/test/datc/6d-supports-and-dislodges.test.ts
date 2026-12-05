import { describe, expect, it } from 'vitest';
import { play } from './helpers.js';

describe('DATC 6.D supports and dislodges', () => {
  it('6.D.1 a supported Hold prevents dislodgement', () => {
    const r = play('austria: F adr, A tri; italy: A ven, A tyl', [
      'F adr S A tri - ven',
      'A tri - ven',
      'A ven H',
      'A tyl S A ven',
    ]);
    expect(r.at('ven')).toBe('A ven');
    expect(r.nationAt('ven')).toBe('italy');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.D.2 a Move cuts Support to a Hold', () => {
    const r = play('austria: F adr, A tri, A vie; italy: A ven, A tyl', [
      'F adr S A tri - ven',
      'A tri - ven',
      'A vie - tyl',
      'A ven H',
      'A tyl S A ven',
    ]);
    expect(r.outcome('A tyl S A ven')).toBe('cut');
    expect(r.nationAt('ven')).toBe('austria');
    expect(r.dislodged()).toEqual(['ven']);
    expect(r.at('tyl')).toBe('A tyl');
  });

  it('6.D.3 a Move cuts Support to a Move', () => {
    const r = play('austria: F adr, A tri; italy: A ven, F ion', [
      'F adr S A tri - ven',
      'A tri - ven',
      'A ven H',
      'F ion - adr',
    ]);
    expect(r.outcome('F adr S A tri - ven')).toBe('cut');
    expect(r.at('tri')).toBe('A tri');
    expect(r.at('adr')).toBe('F adr');
    expect(r.at('ion')).toBe('F ion');
  });

  it('6.D.4 a Unit that supports a Hold can itself receive Support to hold', () => {
    const r = play('germany: A ber, F kie; russia: F bal, A pru', [
      'A ber S F kie',
      'F kie S A ber',
      'F bal S A pru - ber',
      'A pru - ber',
    ]);
    expect(r.outcome('A ber S F kie')).toBe('cut');
    expect(r.outcome('F kie S A ber')).toBe('succeeded');
    expect(r.at('ber')).toBe('A ber');
    expect(r.at('pru')).toBe('A pru');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.D.5 a Unit that supports a Move can itself receive Support to hold', () => {
    const r = play('germany: A ber, F kie, A mun; russia: F bal, A pru', [
      'A ber S A mun - sil',
      'F kie S A ber',
      'A mun - sil',
      'F bal S A pru - ber',
      'A pru - ber',
    ]);
    expect(r.at('ber')).toBe('A ber');
    expect(r.at('pru')).toBe('A pru');
    expect(r.at('sil')).toBe('A sil');
  });

  it('6.D.6 Support to hold is allowed for a convoying Fleet', () => {
    const r = play('germany: A ber, F bal, F pru; russia: F lvn, F bot', [
      'A ber - swe',
      'F bal C A ber - swe',
      'F pru S F bal',
      'F lvn - bal',
      'F bot S F lvn - bal',
    ]);
    expect(r.at('bal')).toBe('F bal');
    expect(r.nationAt('bal')).toBe('germany');
    expect(r.at('swe')).toBe('A swe');
  });

  it('6.D.7 Support to hold cannot be given to a Unit that is moving', () => {
    const r = play('germany: F bal, F ber; russia: F lvn, F bot, F swe', [
      'F bal - swe',
      'F ber S F bal',
      'F lvn - bal',
      'F bot S F lvn - bal',
      'F swe H',
    ]);
    expect(r.outcome('F ber S F bal')).toBe('failed');
    expect(r.at('bal')).toBe('F bal');
    expect(r.nationAt('bal')).toBe('russia');
    expect(r.dislodged()).toEqual(['bal']);
  });

  it('6.D.8 a failed convoyed Army cannot receive Support to hold', () => {
    const r = play('austria: F ion, A ser, A alb; turkey: A gre, A bul', [
      'F ion H',
      'A ser S A alb - gre',
      'A alb - gre',
      'A gre - nap',
      'A bul S A gre',
    ]);
    expect(r.outcome('A gre - nap')).toBe('dislodged');
    expect(r.outcome('A bul S A gre')).toBe('failed');
    expect(r.nationAt('gre')).toBe('austria');
    expect(r.dislodged()).toEqual(['gre']);
  });

  it('6.D.9 Support to a Move cannot be given to a Unit that holds', () => {
    const r = play('austria: A alb, A tri; italy: A ven, A tyl', [
      'A alb S A tri - ser',
      'A tri H',
      'A ven - tri',
      'A tyl S A ven - tri',
    ]);
    expect(r.outcome('A alb S A tri - ser')).toBe('failed');
    expect(r.nationAt('tri')).toBe('italy');
    expect(r.dislodged()).toEqual(['tri']);
  });

  it('6.D.10 a Nation cannot dislodge its own Unit', () => {
    const r = play('germany: A ber, F kie, A mun', [
      'A ber H',
      'F kie - ber',
      'A mun S F kie - ber',
    ]);
    expect(r.at('ber')).toBe('A ber');
    expect(r.at('kie')).toBe('F kie');
    expect(r.dislodged()).toEqual([]);
    expect(r.outcome('F kie - ber')).toBe('bounced');
  });

  it('6.D.11 a Nation cannot dislodge its own Unit that is returning to its place', () => {
    const r = play('germany: A ber, F kie, A mun; russia: A war', [
      'A ber - pru',
      'F kie - ber',
      'A mun S F kie - ber',
      'A war - pru',
    ]);
    expect([r.at('ber'), r.at('kie'), r.at('war')]).toEqual(['A ber', 'F kie', 'A war']);
    expect(r.at('pru')).toBeUndefined();
  });

  it('6.D.12 Support for a foreign attack on your own Unit does not count', () => {
    const r = play('austria: F tri, A vie; italy: A ven', [
      'F tri H',
      'A vie S A ven - tri',
      'A ven - tri',
    ]);
    expect(r.at('tri')).toBe('F tri');
    expect(r.at('ven')).toBe('A ven');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.D.13 Support for a foreign attack on your own returning Unit does not count', () => {
    const r = play('austria: F tri, A vie; italy: A ven, F apu', [
      'F tri - adr',
      'A vie S A ven - tri',
      'A ven - tri',
      'F apu - adr',
    ]);
    expect(r.at('tri')).toBe('F tri');
    expect(r.at('ven')).toBe('A ven');
    expect(r.at('apu')).toBe('F apu');
    expect(r.at('adr')).toBeUndefined();
  });

  it('6.D.14 Support from the defending Nation is not enough to dislodge, even with other Support cut', () => {
    const r = play('austria: F tri, A vie; italy: A ven, A tyl; germany: A mun', [
      'F tri H',
      'A vie S A ven - tri',
      'A ven - tri',
      'A tyl S A ven - tri',
      'A mun - tyl',
    ]);
    expect(r.outcome('A tyl S A ven - tri')).toBe('cut');
    expect(r.at('tri')).toBe('F tri');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.D.15 the defender cannot cut Support for an attack on itself', () => {
    const r = play('russia: F con, F bla; turkey: A ank', [
      'F con S F bla - ank',
      'F bla - ank',
      'A ank - con',
    ]);
    expect(r.outcome('F con S F bla - ank')).toBe('succeeded');
    expect(r.at('ank')).toBe('F ank');
    expect(r.nationAt('ank')).toBe('russia');
    expect(r.dislodged()).toEqual(['ank']);
    expect(r.at('con')).toBe('F con');
  });

  it('6.D.17 dislodgement cuts Support', () => {
    const r = play('russia: F con, F bla; turkey: F ank, A smy, A arm', [
      'F con S F bla - ank',
      'F bla - ank',
      'F ank - con',
      'A smy S F ank - con',
      'A arm - ank',
    ]);
    expect(r.outcome('F con S F bla - ank')).toBe('dislodged');
    expect(r.nationAt('con')).toBe('turkey');
    expect(r.dislodged()).toEqual(['con']);
    expect(r.at('bla')).toBe('F bla');
    expect(r.at('arm')).toBe('A arm');
    expect(r.at('ank')).toBeUndefined();
    expect(r.standoffs()).toEqual(['ank']);
  });

  it('6.D.20 a Unit cannot cut the Support of its own Nation', () => {
    const r = play('england: F lon, F nth, A yor; france: F eng, F bel', [
      'F lon S F nth',
      'F nth H',
      'A yor - lon',
      'F eng - nth',
      'F bel S F eng - nth',
    ]);
    expect(r.outcome('F lon S F nth')).toBe('succeeded');
    expect(r.at('nth')).toBe('F nth');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.D.21 dislodging a Unit does not cancel a Support it cut', () => {
    const r = play('austria: F tri; italy: A ven, A tyl; germany: A mun; russia: A sil, A ber', [
      'F tri H',
      'A ven - tri',
      'A tyl S A ven - tri',
      'A mun - tyl',
      'A sil - mun',
      'A ber S A sil - mun',
    ]);
    expect(r.outcome('A tyl S A ven - tri')).toBe('cut');
    expect(r.at('tri')).toBe('F tri');
    expect(r.nationAt('mun')).toBe('russia');
    expect(r.dislodged()).toEqual(['mun']);
  });

  it('6.D.22 an impossible Fleet move cannot be supported', () => {
    const r = play('germany: F kie, A bur; russia: A mun, A ber', [
      'F kie - mun',
      'A bur S F kie - mun',
      'A mun - kie',
      'A ber S A mun - kie',
    ]);
    expect(r.outcome('F kie - mun')).toBe('invalid');
    expect(r.outcome('A bur S F kie - mun')).toBe('failed');
    expect(r.nationAt('kie')).toBe('russia');
    expect(r.dislodged()).toEqual(['kie']);
  });

  it('6.D.24 an impossible Army move cannot be supported', () => {
    const r = play('france: A mar, F spa/sc; italy: F gol, F tys', [
      'A mar - gol',
      'F spa/sc S A mar - gol',
      'F gol H',
      'F tys - gol',
    ]);
    expect(r.outcome('A mar - gol')).toBe('invalid');
    expect(r.outcome('F spa/sc S A mar - gol')).toBe('failed');
    expect(r.at('gol')).toBe('F gol');
    expect(r.at('mar')).toBe('A mar');
  });

  it('6.D.33 unwanted Support is allowed', () => {
    const r = play('austria: A ser, A vie; russia: A gal; turkey: A bul', [
      'A ser - bud',
      'A vie - bud',
      'A gal S A ser - bud',
      'A bul - ser',
    ]);
    expect(r.at('bud')).toBe('A bud');
    expect(r.nationAt('bud')).toBe('austria');
    expect(r.at('vie')).toBe('A vie');
    expect(r.at('ser')).toBe('A ser');
    expect(r.nationAt('ser')).toBe('turkey');
  });

  it('6.D.34 Support targeting its own Province is not allowed', () => {
    const r = play('germany: A ber, A sil, F bal; russia: A pru', [
      'A ber S A pru - ber',
      'A sil S A pru - ber',
      'F bal S A pru - ber',
      'A pru - ber',
    ]);
    expect(r.outcome('A ber S A pru - ber')).toBe('invalid');
    expect(r.at('ber')).toBe('A ber');
    expect(r.dislodged()).toEqual([]);
  });

  // The DATC document could not be downloaded in this environment, so these cases are
  // listed by number and left for a later pass rather than restated from uncertain memory.
  it.todo(
    '6.D.16 convoying a Unit to dislodge a Unit of the same Nation is allowed (needs Convoys)',
  );
  it.todo('6.D.18 a surviving Unit will sustain Support');
  it.todo('6.D.19 a Unit that survives in an alternative way still sustains Support');
  it.todo('6.D.23 an impossible coast Move cannot be supported');
  it.todo('6.D.25 to 6.D.32 failing, impossible and missing-Fleet Support variants');
});
