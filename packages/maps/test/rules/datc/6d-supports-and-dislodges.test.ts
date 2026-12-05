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

  it('Support to hold cannot be given to a Unit that is moving, even without a second Army', () => {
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

  it('an Army whose Move fails cannot receive Support to hold', () => {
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

  it('Support to a Move cannot be given to a Unit that holds, with Venice attacking Trieste', () => {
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

  it('Support from the defending Nation is not enough to dislodge, even with other Support cut', () => {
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

  it('an Army cannot cut Support for an attack on its own Province', () => {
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

  it('a Unit cannot cut the Support of its own Nation when the supported Fleet holds', () => {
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

  it('an impossible Army move into the Gulf of Lyon cannot be supported, with Tyrrhenian attack', () => {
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

  it('Support for a Move into the supporter own Province is not allowed, with a Fleet in the Baltic', () => {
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

  it('6.D.7 Support to hold cannot be given to a Unit that is moving', () => {
    const r = play('germany: F bal, F pru; russia: F lvn, F bot, A fin', [
      'F bal - swe',
      'F pru S F bal',
      'F lvn - bal',
      'F bot S F lvn - bal',
      'A fin - swe',
    ]);
    expect(r.outcome('F bal - swe')).toBe('dislodged');
    expect(r.outcome('A fin - swe')).toBe('bounced');
    expect(r.outcome('F pru S F bal')).toBe('failed');
    expect(r.dislodged()).toEqual(['bal']);
    expect([r.at('bal'), r.nationAt('bal'), r.at('pru'), r.at('bot'), r.at('fin')]).toEqual([
      'F bal',
      'russia',
      'F pru',
      'F bot',
      'A fin',
    ]);
  });

  it('6.D.8 a failed convoy cannot receive Support to hold', () => {
    // The Army tried to move, so Bulgaria's Support to hold does nothing. Greece to Naples is a
    // possible Convoy (through the Ionian Sea), so the Order is not made a Hold.
    const r = play('austria: F ion, A ser, A alb; turkey: A gre, A bul', [
      'F ion H',
      'A ser S A alb - gre',
      'A alb - gre',
      'A gre - nap',
      'A bul S A gre',
    ]);
    expect(r.outcome('A bul S A gre')).toBe('failed');
    expect(r.dislodged()).toEqual(['gre']);
    expect([r.at('ion'), r.at('ser'), r.at('bul')]).toEqual(['F ion', 'A ser', 'A bul']);
    expect(r.nationAt('gre')).toBe('austria');
  });

  it('6.D.9 Support to a Move cannot be given to a Unit that holds', () => {
    const r = play('italy: A ven, A tyl; austria: A alb, A tri', [
      'A ven - tri',
      'A tyl S A ven - tri',
      'A alb S A tri - ser',
      'A tri H',
    ]);
    expect(r.outcome('A alb S A tri - ser')).toBe('failed');
    expect(r.dislodged()).toEqual(['tri']);
    expect([r.nationAt('tri'), r.at('tyl'), r.nationAt('alb')]).toEqual([
      'italy',
      'A tyl',
      'austria',
    ]);
  });

  it('6.D.14 supporting a foreign Unit is not enough to prevent dislodgement', () => {
    // The attack on Trieste is strong enough by itself; Austria's own Support does not help it.
    const r = play('austria: F tri, A vie; italy: A ven, A tyl, F adr', [
      'F tri H',
      'A vie S A ven - tri',
      'A ven - tri',
      'A tyl S A ven - tri',
      'F adr S A ven - tri',
    ]);
    expect(r.dislodged()).toEqual(['tri']);
    expect(r.nationAt('tri')).toBe('italy');
    expect([r.at('vie'), r.at('tyl'), r.at('adr')]).toEqual(['A vie', 'A tyl', 'F adr']);
  });

  it('6.D.15 the defender cannot cut Support for an attack on itself', () => {
    const r = play('russia: F con, F bla; turkey: F ank', [
      'F con S F bla - ank',
      'F bla - ank',
      'F ank - con',
    ]);
    expect(r.outcome('F con S F bla - ank')).toBe('succeeded');
    expect(r.outcome('F bla - ank')).toBe('succeeded');
    expect(r.dislodged()).toEqual(['ank']);
    expect([r.nationAt('con'), r.nationAt('ank'), r.at('bla')]).toEqual([
      'russia',
      'russia',
      undefined,
    ]);
  });

  it('6.D.16 convoying a Unit that dislodges a Unit of the same Nation is allowed', () => {
    const r = play('england: A lon, F nth; france: F eng, A bel', [
      'A lon H',
      'F nth C A bel - lon',
      'F eng S A bel - lon',
      'A bel - lon',
    ]);
    expect(r.dislodged()).toEqual(['lon']);
    expect(r.outcome('A bel - lon')).toBe('succeeded');
    expect([r.nationAt('lon'), r.at('nth'), r.at('eng')]).toEqual(['france', 'F nth', 'F eng']);
  });

  it('6.D.18 a surviving Unit will sustain Support', () => {
    const r = play('russia: F con, F bla, A bul; turkey: F ank, A smy, A arm', [
      'F con S F bla - ank',
      'F bla - ank',
      'A bul S F con',
      'F ank - con',
      'A smy S F ank - con',
      'A arm - ank',
    ]);
    expect(r.dislodged()).toEqual(['ank']);
    expect(r.outcome('F ank - con')).toBe('dislodged');
    expect(r.outcome('A arm - ank')).toBe('bounced');
    expect(r.nationAt('ank')).toBe('russia');
    expect([r.nationAt('con'), r.at('bul'), r.at('smy'), r.at('arm')]).toEqual([
      'russia',
      'A bul',
      'A smy',
      'A arm',
    ]);
  });

  it('6.D.19 a Unit that survives in an alternative way still sustains Support', () => {
    // Constantinople would be dislodged only with help from a Russian Army, which does not count.
    const r = play('russia: F con, F bla, A smy; turkey: F ank', [
      'F con S F bla - ank',
      'F bla - ank',
      'A smy S F ank - con',
      'F ank - con',
    ]);
    expect(r.dislodged()).toEqual(['ank']);
    expect(r.outcome('F ank - con')).toBe('dislodged');
    expect([r.nationAt('con'), r.nationAt('ank'), r.at('smy')]).toEqual([
      'russia',
      'russia',
      'A smy',
    ]);
  });

  it('6.D.20 a Unit cannot cut the Support of its own Nation', () => {
    const r = play('england: F lon, F nth, A yor; france: F eng', [
      'F lon S F nth - eng',
      'F nth - eng',
      'A yor - lon',
      'F eng H',
    ]);
    expect(r.outcome('F lon S F nth - eng')).toBe('succeeded');
    expect(r.outcome('A yor - lon')).toBe('bounced');
    expect(r.dislodged()).toEqual(['eng']);
    expect([r.nationAt('eng'), r.at('lon'), r.at('yor')]).toEqual(['england', 'F lon', 'A yor']);
  });

  it('6.D.23 an impossible coast Move cannot be supported', () => {
    // Spain's north coast has no sea link to the Gulf of Lyon, so Marseilles' Support fails.
    const r = play('italy: F gol, F wes; france: F spa/nc, F mar', [
      'F gol - spa/sc',
      'F wes S F gol - spa/sc',
      'F spa/nc - gol',
      'F mar S F spa/nc - gol',
    ]);
    expect(r.outcome('F spa/nc - gol')).toBe('invalid');
    expect(r.outcome('F mar S F spa/nc - gol')).toBe('failed');
    expect(r.dislodged()).toEqual(['spa']);
    expect([r.at('spa/sc'), r.nationAt('spa'), r.at('wes'), r.at('mar')]).toEqual([
      'F spa/sc',
      'italy',
      'F wes',
      'F mar',
    ]);
  });

  it('6.D.24 an impossible Army move cannot be supported', () => {
    const r = play('france: A mar, F spa/sc; italy: F gol; turkey: F tys, F wes', [
      'A mar - gol',
      'F spa/sc S A mar - gol',
      'F gol H',
      'F tys S F wes - gol',
      'F wes - gol',
    ]);
    expect(r.outcome('A mar - gol')).toBe('invalid');
    expect(r.outcome('F spa/sc S A mar - gol')).toBe('failed');
    expect(r.dislodged()).toEqual(['gol']);
    expect([r.nationAt('gol'), r.at('mar'), r.at('spa/sc'), r.at('tys')]).toEqual([
      'turkey',
      'A mar',
      'F spa/sc',
      'F tys',
    ]);
  });

  it('6.D.25 a failing Support to hold can be supported', () => {
    const r = play('germany: A ber, F kie; russia: F bal, A pru', [
      'A ber S A pru',
      'F kie S A ber',
      'F bal S A pru - ber',
      'A pru - ber',
    ]);
    expect(r.outcome('A ber S A pru')).toBe('failed');
    expect(r.outcome('A pru - ber')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('ber'), r.at('kie'), r.at('bal'), r.at('pru')]).toEqual([
      'A ber',
      'F kie',
      'F bal',
      'A pru',
    ]);
  });

  it('6.D.26 a failing Support to move can be supported', () => {
    const r = play('germany: A ber, F kie; russia: F bal, A pru', [
      'A ber S A pru - sil',
      'F kie S A ber',
      'F bal S A pru - ber',
      'A pru - ber',
    ]);
    expect(r.outcome('A ber S A pru - sil')).toBe('failed');
    expect(r.outcome('A pru - ber')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('ber'), r.at('kie'), r.at('bal'), r.at('pru')]).toEqual([
      'A ber',
      'F kie',
      'F bal',
      'A pru',
    ]);
  });

  it('6.D.27 a failing Convoy can be supported', () => {
    const r = play('england: F swe, F den; germany: A ber; russia: F bal, F pru', [
      'F swe - bal',
      'F den S F swe - bal',
      'A ber H',
      'F bal C A ber - lvn',
      'F pru S F bal',
    ]);
    expect(r.outcome('F pru S F bal')).toBe('succeeded');
    expect(r.outcome('F swe - bal')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('swe'), r.at('den'), r.at('ber'), r.at('bal'), r.at('pru')]).toEqual([
      'F swe',
      'F den',
      'A ber',
      'F bal',
      'F pru',
    ]);
    expect(r.nationAt('bal')).toBe('russia');
  });

  it('6.D.28 an impossible Move and a Support to hold', () => {
    // ADR 0005: an impossible Order holds, so the Support to hold counts.
    const r = play('austria: A bud; russia: F rum; turkey: F bla, A bul', [
      'A bud S F rum',
      'F rum - hol',
      'F bla - rum',
      'A bul S F bla - rum',
    ]);
    expect(r.outcome('F rum - hol')).toBe('invalid');
    expect(r.outcome('F bla - rum')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('bud'), r.at('rum'), r.at('bla'), r.at('bul')]).toEqual([
      'A bud',
      'F rum',
      'F bla',
      'A bul',
    ]);
    expect(r.nationAt('rum')).toBe('russia');
  });

  it('6.D.29 a Move to an impossible coast and a Support to hold', () => {
    // ADR 0005: a named coast the Fleet cannot reach makes the Order invalid, so it holds.
    const r = play('austria: A bud; russia: F rum; turkey: F bla, A bul', [
      'A bud S F rum',
      'F rum - bul/sc',
      'F bla - rum',
      'A bul S F bla - rum',
    ]);
    expect(r.outcome('F rum - bul/sc')).toBe('invalid');
    expect(r.outcome('F bla - rum')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('bud'), r.at('rum'), r.at('bla'), r.at('bul')]).toEqual([
      'A bud',
      'F rum',
      'F bla',
      'A bul',
    ]);
    expect(r.nationAt('rum')).toBe('russia');
  });

  it('6.D.30 a Move without a coast and a Support to hold', () => {
    // ADR 0005: Constantinople can reach both coasts of Bulgaria, so a Move that names no
    // coast is invalid and the Fleet holds.
    const r = play('italy: F aeg; russia: F con; turkey: F bla, A bul', [
      'F aeg S F con',
      'F con - bul',
      'F bla - con',
      'A bul S F bla - con',
    ]);
    expect(r.outcome('F con - bul')).toBe('invalid');
    expect(r.outcome('F bla - con')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('aeg'), r.at('con'), r.at('bla'), r.at('bul')]).toEqual([
      'F aeg',
      'F con',
      'F bla',
      'A bul',
    ]);
    expect(r.nationAt('con')).toBe('russia');
  });

  it('6.D.31 a tricky impossible Support: the Army has no Convoy and stays', () => {
    // The only Convoy route for Rumania to Armenia is through the Black Sea, and a Fleet that
    // supports cannot also convoy. The Army gets no Convoy and nothing moves.
    const r = play('austria: A rum; turkey: F bla', ['A rum - arm', 'F bla S A rum - arm']);
    expect(r.outcome('A rum - arm')).toBe('failed');
    expect([r.at('rum'), r.at('bla'), r.at('arm')]).toEqual(['A rum', 'F bla', undefined]);
  });

  // The DATC also wants the Support itself ruled impossible (and left out of the legal Orders).
  // The engine adjudicates the position correctly but reports the Support as given, because it
  // checks a Support without looking at the Convoy route of the supported Move.
  it.todo('6.D.31 the Support in the tricky case is invalid and not listed as a legal Order');

  it('6.D.32 a missing Fleet', () => {
    // The Army's Order to Yorkshire is impossible here (no Fleet in the North Sea), so it is
    // treated as a Hold and the French Support to hold in London succeeds.
    const r = play('england: F edi, A lvp; france: F lon; germany: A yor', [
      'F edi S A lvp - yor',
      'A lvp - yor',
      'F lon S A yor',
      'A yor - hol',
    ]);
    expect(r.outcome('A yor - hol')).toBe('invalid');
    expect(r.outcome('A lvp - yor')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect([r.at('edi'), r.at('lvp'), r.at('lon'), r.at('yor')]).toEqual([
      'F edi',
      'A lvp',
      'F lon',
      'A yor',
    ]);
    expect(r.nationAt('yor')).toBe('germany');
  });

  it('6.D.34 Support targeting its own Province is not allowed', () => {
    const r = play('germany: A ber, A sil, F bal; italy: A pru; russia: A war, A lvn', [
      'A ber - pru',
      'A sil S A ber - pru',
      'F bal S A ber - pru',
      'A pru S A lvn - pru',
      'A war S A lvn - pru',
      'A lvn - pru',
    ]);
    expect(r.outcome('A pru S A lvn - pru')).toBe('invalid');
    expect(r.outcome('A lvn - pru')).toBe('bounced');
    expect(r.dislodged()).toEqual(['pru']);
    expect([r.nationAt('pru'), r.at('sil'), r.at('bal'), r.at('war'), r.at('lvn')]).toEqual([
      'germany',
      'A sil',
      'F bal',
      'A war',
      'A lvn',
    ]);
  });
});
