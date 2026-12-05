import { describe, expect, it } from 'vitest';
import { play } from './helpers.js';

describe('DATC 6.E head to head battles and beleaguered garrisons', () => {
  it('6.E.1 a dislodged Unit has no effect on the Province its attacker came from', () => {
    const r = play('germany: A ber, F kie, A sil; russia: A pru', [
      'A ber - pru',
      'F kie - ber',
      'A sil S A ber - pru',
      'A pru - ber',
    ]);
    expect(r.at('pru')).toBe('A pru');
    expect(r.nationAt('pru')).toBe('germany');
    expect(r.at('ber')).toBe('F ber');
    expect(r.dislodged()).toEqual(['pru']);
  });

  it('6.E.2 a Nation cannot dislodge its own Unit in a head to head battle', () => {
    const r = play('germany: A ber, F kie, A mun', [
      'A ber - kie',
      'F kie - ber',
      'A mun S A ber - kie',
    ]);
    expect(r.at('ber')).toBe('A ber');
    expect(r.at('kie')).toBe('F kie');
    expect(r.dislodged()).toEqual([]);
  });

  it('a Nation gets no help from its own Support in dislodging its own Unit', () => {
    const r = play('germany: A kie, A ber, A mun', [
      'A kie - ber',
      'A ber - kie',
      'A mun S A kie - ber',
    ]);
    expect(r.at('kie')).toBe('A kie');
    expect(r.at('ber')).toBe('A ber');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.E.3 a Nation gets no help from its own Support in dislodging its own Unit', () => {
    const r = play('germany: A ber, A mun; england: F kie', [
      'A ber - kie',
      'A mun S F kie - ber',
      'F kie - ber',
    ]);
    expect([r.at('ber'), r.at('mun'), r.at('kie')]).toEqual(['A ber', 'A mun', 'F kie']);
    expect(r.nationAt('ber')).toBe('germany');
    expect(r.nationAt('kie')).toBe('england');
    expect(r.outcome('A ber - kie')).toBe('bounced');
    expect(r.outcome('F kie - ber')).toBe('bounced');
  });

  it('6.E.4 a loser that is not dislodged still has effect on its attacker area', () => {
    const r = play(
      'germany: F hol, F hel, F ska; france: F nth, F bel; england: F edi, F yor, F nwg; ' +
        'austria: A kie, A ruh',
      [
        'F hol - nth',
        'F hel S F hol - nth',
        'F ska S F hol - nth',
        'F nth - hol',
        'F bel S F nth - hol',
        'F edi S F nwg - nth',
        'F yor S F nwg - nth',
        'F nwg - nth',
        'A kie S A ruh - hol',
        'A ruh - hol',
      ],
    );
    expect(r.outcome('F hol - nth')).toBe('bounced');
    expect(r.outcome('F nth - hol')).toBe('bounced');
    expect(r.outcome('F nwg - nth')).toBe('bounced');
    expect(r.outcome('A ruh - hol')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(
      ['hol', 'hel', 'ska', 'nth', 'bel', 'edi', 'yor', 'nwg', 'kie', 'ruh'].map((p) => r.at(p)),
    ).toEqual([
      'F hol',
      'F hel',
      'F ska',
      'F nth',
      'F bel',
      'F edi',
      'F yor',
      'F nwg',
      'A kie',
      'A ruh',
    ]);
  });

  it('6.E.5 a loser dislodged by another Unit still has effect on the winner area', () => {
    const r = play(
      'germany: F hol, F hel, F ska; france: F nth, F bel; england: F edi, F yor, F nwg, F lon; ' +
        'austria: A kie, A ruh',
      [
        'F hol - nth',
        'F hel S F hol - nth',
        'F ska S F hol - nth',
        'F nth - hol',
        'F bel S F nth - hol',
        'F edi S F nwg - nth',
        'F yor S F nwg - nth',
        'F nwg - nth',
        'F lon S F nwg - nth',
        'A kie S A ruh - hol',
        'A ruh - hol',
      ],
    );
    expect(r.dislodged()).toEqual(['nth']);
    expect(r.outcome('F hol - nth')).toBe('bounced');
    expect(r.outcome('A ruh - hol')).toBe('bounced');
    expect(r.outcome('F nwg - nth')).toBe('succeeded');
    expect(r.nationAt('nth')).toBe('england');
    expect(r.at('nwg')).toBeUndefined();
    expect([r.at('hol'), r.at('hel'), r.at('ska'), r.at('bel'), r.at('ruh')]).toEqual([
      'F hol',
      'F hel',
      'F ska',
      'F bel',
      'A ruh',
    ]);
  });

  it('6.E.6 a Unit not dislodged because of its own Support still has effect', () => {
    const r = play('germany: F hol, F hel; france: F nth, F bel, F eng; austria: A kie, A ruh', [
      'F hol - nth',
      'F hel S F hol - nth',
      'F nth - hol',
      'F bel S F nth - hol',
      'F eng S F hol - nth',
      'A kie S A ruh - hol',
      'A ruh - hol',
    ]);
    expect(r.outcome('F hol - nth')).toBe('bounced');
    expect(r.outcome('F nth - hol')).toBe('bounced');
    expect(r.outcome('A ruh - hol')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(['hol', 'hel', 'nth', 'bel', 'eng', 'kie', 'ruh'].map((p) => r.at(p))).toEqual([
      'F hol',
      'F hel',
      'F nth',
      'F bel',
      'F eng',
      'A kie',
      'A ruh',
    ]);
  });

  it('6.E.7 no self dislodgement with a beleaguered garrison', () => {
    const r = play('england: F nth, F yor; germany: F hol, F hel; russia: F ska, F nwy', [
      'F nth H',
      'F yor S F nwy - nth',
      'F hol S F hel - nth',
      'F hel - nth',
      'F ska S F nwy - nth',
      'F nwy - nth',
    ]);
    expect(r.dislodged()).toEqual([]);
    expect(['nth', 'yor', 'hol', 'hel', 'ska', 'nwy'].map((p) => r.at(p))).toEqual([
      'F nth',
      'F yor',
      'F hol',
      'F hel',
      'F ska',
      'F nwy',
    ]);
    expect(r.nationAt('nth')).toBe('england');
  });

  it('6.E.8 no self dislodgement with a beleaguered garrison in a head to head battle', () => {
    const r = play('england: F nth, F yor; germany: F hol, F hel; russia: F ska, F nwy', [
      'F nth - nwy',
      'F yor S F nwy - nth',
      'F hol S F hel - nth',
      'F hel - nth',
      'F ska S F nwy - nth',
      'F nwy - nth',
    ]);
    expect(r.dislodged()).toEqual([]);
    expect(['nth', 'yor', 'hol', 'hel', 'ska', 'nwy'].map((p) => r.at(p))).toEqual([
      'F nth',
      'F yor',
      'F hol',
      'F hel',
      'F ska',
      'F nwy',
    ]);
    expect(r.nationAt('nth')).toBe('england');
    expect(r.nationAt('nwy')).toBe('russia');
  });

  it('6.E.9 almost a self dislodgement with a beleaguered garrison', () => {
    const r = play('england: F nth, F yor; germany: F hol, F hel; russia: F ska, F nwy', [
      'F nth - nwg',
      'F yor S F nwy - nth',
      'F hol S F hel - nth',
      'F hel - nth',
      'F ska S F nwy - nth',
      'F nwy - nth',
    ]);
    expect(r.dislodged()).toEqual([]);
    expect(r.nationAt('nth')).toBe('russia');
    expect(r.nationAt('nwg')).toBe('england');
    expect(['yor', 'hol', 'hel', 'ska', 'nwy'].map((p) => r.at(p))).toEqual([
      'F yor',
      'F hol',
      'F hel',
      'F ska',
      undefined,
    ]);
  });

  it('6.E.10 an almost circular movement with a beleaguered garrison and no self dislodgement', () => {
    const r = play('england: F nth, F yor; germany: F hol, F hel, F den; russia: F ska, F nwy', [
      'F nth - den',
      'F yor S F nwy - nth',
      'F hol S F hel - nth',
      'F hel - nth',
      'F den - hel',
      'F ska S F nwy - nth',
      'F nwy - nth',
    ]);
    expect(r.dislodged()).toEqual([]);
    expect(['nth', 'yor', 'hol', 'hel', 'den', 'ska', 'nwy'].map((p) => r.at(p))).toEqual([
      'F nth',
      'F yor',
      'F hol',
      'F hel',
      'F den',
      'F ska',
      'F nwy',
    ]);
  });

  it('6.E.11 beleaguered garrison, then a swap through an adjacent convoy and a two coast Province', () => {
    // ADR 0005: Support ignores coasts, so the Fleet may enter Spain on either coast.
    const r = play('france: A spa, F mao, F gol; germany: A mar, A gas; italy: F por, F wes', [
      'A spa - por via convoy',
      'F mao C A spa - por',
      'F gol S F por - spa/nc',
      'A mar S A gas - spa',
      'A gas - spa',
      'F por - spa/nc',
      'F wes S F por - spa/nc',
    ]);
    expect(r.outcome('A spa - por via convoy')).toBe('succeeded');
    expect(r.outcome('F por - spa/nc')).toBe('succeeded');
    expect(r.outcome('A gas - spa')).toBe('bounced');
    expect(r.at('spa/nc')).toBe('F spa/nc');
    expect(r.nationAt('spa')).toBe('italy');
    expect(r.at('por')).toBe('A por');
    expect(r.nationAt('por')).toBe('france');
    expect([r.at('mao'), r.at('gol'), r.at('mar'), r.at('gas'), r.at('wes')]).toEqual([
      'F mao',
      'F gol',
      'A mar',
      'A gas',
      'F wes',
    ]);
  });

  it('6.E.12 a Support on an attack on its own Unit can be used for other means', () => {
    const r = play('austria: A bud, A ser; italy: A vie; russia: A gal, A rum', [
      'A bud - rum',
      'A ser S A vie - bud',
      'A vie - bud',
      'A gal - bud',
      'A rum S A gal - bud',
    ]);
    expect(r.dislodged()).toEqual([]);
    expect(['bud', 'ser', 'vie', 'gal', 'rum'].map((p) => r.at(p))).toEqual([
      'A bud',
      'A ser',
      'A vie',
      'A gal',
      'A rum',
    ]);
  });

  it('6.E.13 a three way beleaguered garrison', () => {
    const r = play(
      'england: F edi, F yor; france: F bel, F eng; germany: F nth; russia: F nwg, F nwy',
      [
        'F edi S F yor - nth',
        'F yor - nth',
        'F bel - nth',
        'F eng S F bel - nth',
        'F nth H',
        'F nwg - nth',
        'F nwy S F nwg - nth',
      ],
    );
    expect(r.dislodged()).toEqual([]);
    expect(['edi', 'yor', 'bel', 'eng', 'nth', 'nwg', 'nwy'].map((p) => r.at(p))).toEqual([
      'F edi',
      'F yor',
      'F bel',
      'F eng',
      'F nth',
      'F nwg',
      'F nwy',
    ]);
    expect(r.nationAt('nth')).toBe('germany');
  });

  it('6.E.14 an illegal head to head battle can still defend', () => {
    // Edinburgh is not next to Liverpool by sea, so the Fleet's Order is invalid, but
    // the Fleet still holds with strength one against the Army.
    const r = play('england: A lvp; russia: F edi', ['A lvp - edi', 'F edi - lvp']);
    expect(r.outcome('A lvp - edi')).toBe('bounced');
    expect(r.outcome('F edi - lvp')).toBe('invalid');
    expect([r.at('lvp'), r.at('edi')]).toEqual(['A lvp', 'F edi']);
  });

  it('6.E.15 the friendly head to head battle', () => {
    const r = play(
      'england: F hol, A ruh; france: A kie, A mun, A sil; germany: A ber, F den, F hel; ' +
        'russia: F bal, A pru',
      [
        'F hol S A ruh - kie',
        'A ruh - kie',
        'A kie - ber',
        'A mun S A kie - ber',
        'A sil S A kie - ber',
        'A ber - kie',
        'F den S A ber - kie',
        'F hel S A ber - kie',
        'F bal S A pru - ber',
        'A pru - ber',
      ],
    );
    expect(r.outcome('A ruh - kie')).toBe('bounced');
    expect(r.outcome('A kie - ber')).toBe('bounced');
    expect(r.outcome('A ber - kie')).toBe('bounced');
    expect(r.outcome('A pru - ber')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(
      ['hol', 'ruh', 'kie', 'mun', 'sil', 'ber', 'den', 'hel', 'bal', 'pru'].map((p) => r.at(p)),
    ).toEqual([
      'F hol',
      'A ruh',
      'A kie',
      'A mun',
      'A sil',
      'A ber',
      'F den',
      'F hel',
      'F bal',
      'A pru',
    ]);
  });
});

describe('Head to head battles by strength', () => {
  it('lets the stronger Unit win and dislodges the weaker', () => {
    const r = play('austria: A vie; russia: A gal, A boh', [
      'A vie - gal',
      'A gal - vie',
      'A boh S A gal - vie',
    ]);
    expect(r.at('vie')).toBe('A vie');
    expect(r.nationAt('vie')).toBe('russia');
    expect(r.dislodged()).toEqual(['vie']);
    expect(r.results.dislodged[0]?.from).toBe('gal');
    expect(r.outcome('A vie - gal')).toBe('dislodged');
  });

  it('leaves both Units in place when equally strong: no swapping', () => {
    const r = play('austria: A vie; russia: A gal', ['A vie - gal', 'A gal - vie']);
    expect(r.at('vie')).toBe('A vie');
    expect(r.at('gal')).toBe('A gal');
    expect(r.outcome('A vie - gal')).toBe('bounced');
  });
});

describe('Beleaguered garrison', () => {
  it('is not dislodged when two attackers of equal strength stand each other off', () => {
    const r = play('england: F nth, F eng, F bel; germany: F hel, F den', [
      'F nth H',
      'F eng - nth',
      'F bel S F eng - nth',
      'F hel - nth',
      'F den S F hel - nth',
    ]);
    expect(r.at('nth')).toBe('F nth');
    expect(r.nationAt('nth')).toBe('england');
    expect(r.dislodged()).toEqual([]);
  });
});

describe("Beleaguered garrison with a Nation's own attacker", () => {
  it('is not dislodged by its own Nation even when the foreign attack stands off against it', () => {
    const r = play('england: F nth, F eng, F lon; germany: F hel, F den', [
      'F nth H',
      'F eng - nth',
      'F lon S F eng - nth',
      'F hel - nth',
      'F den S F hel - nth',
    ]);
    expect(r.at('nth')).toBe('F nth');
    expect(r.nationAt('nth')).toBe('england');
    expect(r.at('eng')).toBe('F eng');
    expect(r.at('hel')).toBe('F hel');
    expect(r.dislodged()).toEqual([]);
  });

  it('holds against three attackers of equal strength', () => {
    const r = play(
      'england: F nth; germany: F hel, F den; france: F eng, F bel; russia: F nwg, F ska',
      [
        'F nth H',
        'F hel - nth',
        'F den S F hel - nth',
        'F eng - nth',
        'F bel S F eng - nth',
        'F nwg - nth',
        'F ska S F nwg - nth',
      ],
    );
    expect(r.at('nth')).toBe('F nth');
    expect(r.nationAt('nth')).toBe('england');
    expect(r.dislodged()).toEqual([]);
  });

  it('is dislodged once one attacker is stronger than the others', () => {
    const r = play('england: F nth; germany: F hel, F den, F hol; france: F eng, F bel', [
      'F nth H',
      'F hel - nth',
      'F den S F hel - nth',
      'F hol S F hel - nth',
      'F eng - nth',
      'F bel S F eng - nth',
    ]);
    expect(r.nationAt('nth')).toBe('germany');
    expect(r.dislodged()).toEqual(['nth']);
  });
});
