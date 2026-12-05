import { describe, expect, it } from 'vitest';
import { play } from './helpers.js';

describe('DATC 6.G convoying to adjacent Provinces', () => {
  it('two Units can swap places when one of them goes by explicit Convoy', () => {
    const r = play('england: A nwy, F ska; russia: A swe', [
      'A nwy - swe via convoy',
      'F ska C A nwy - swe',
      'A swe - nwy',
    ]);
    expect(r.at('swe')).toBe('A swe');
    expect(r.nationAt('swe')).toBe('england');
    expect(r.nationAt('nwy')).toBe('russia');
    expect(r.dislodged()).toEqual([]);
  });

  it('a Convoy Order does not kidnap an Army that moves to an adjacent Province by land', () => {
    const r = play('england: A nwy; russia: A swe; germany: F ska', [
      'A nwy - swe',
      'A swe - nwy',
      'F ska C A swe - nwy',
    ]);
    expect(r.nationAt('nwy')).toBe('england');
    expect(r.nationAt('swe')).toBe('russia');
    expect(r.outcome('A nwy - swe')).toBe('bounced');
  });

  it('an explicit Convoy that is not there fails and the Army does not go by land', () => {
    const r = play('france: A bel; england: F nth, A hol', [
      'A bel - hol via convoy',
      'F nth H',
      'A hol - kie',
    ]);
    expect(r.outcome('A bel - hol via convoy')).toBe('failed');
    expect(r.at('bel')).toBe('A bel');
    expect(r.at('kie')).toBe('A kie');
  });

  it('an explicit Convoy to an adjacent Province fails when the convoying Fleet is dislodged', () => {
    const r = play('england: A nwy, F ska; germany: F nth, F den', [
      'A nwy - swe via convoy',
      'F ska C A nwy - swe',
      'F nth - ska',
      'F den S F nth - ska',
    ]);
    expect(r.dislodged()).toEqual(['ska']);
    expect(r.outcome('A nwy - swe via convoy')).toBe('failed');
    expect(r.at('nwy')).toBe('A nwy');
  });

  it('a convoyed Army whose Convoy is broken does not cut Support', () => {
    const r = play('england: A lon, F nth; france: A bel, F eng, A pic; germany: F hel, F den', [
      'A lon - bel',
      'F nth C A lon - bel',
      'A bel S A pic - bur',
      'A pic - bur',
      'F hel - nth',
      'F den S F hel - nth',
    ]);
    expect(r.dislodged()).toEqual(['nth']);
    expect(r.outcome('A bel S A pic - bur')).toBe('succeeded');
  });

  // ADR 0006: an Army moves to an adjacent Province by land unless its Order says "via convoy".
  // The DATC offers other readings of "intent" for several cases below; the expected results
  // here are the ones for the explicit rule.

  it('6.G.1 two Units can swap places by Convoy only with an explicit Convoy', () => {
    // Without "via convoy" the Order is a land Move, so this is a plain head to head battle.
    const r = play('england: A nwy, F ska; russia: A swe', [
      'A nwy - swe',
      'F ska C A nwy - swe',
      'A swe - nwy',
    ]);
    expect(r.outcome('A nwy - swe')).toBe('bounced');
    expect(r.outcome('A swe - nwy')).toBe('bounced');
    expect([r.nationAt('nwy'), r.nationAt('swe'), r.at('ska')]).toEqual([
      'england',
      'russia',
      'F ska',
    ]);
  });

  it('6.G.2 kidnapping an Army', () => {
    const r = play('england: A nwy; russia: F swe; germany: F ska', [
      'A nwy - swe',
      'F swe - nwy',
      'F ska C A nwy - swe',
    ]);
    expect(r.outcome('A nwy - swe')).toBe('bounced');
    expect(r.outcome('F swe - nwy')).toBe('bounced');
    expect([r.at('nwy'), r.at('swe'), r.at('ska')]).toEqual(['A nwy', 'F swe', 'F ska']);
  });

  it('6.G.3 kidnapping with a disrupted Convoy', () => {
    const r = play('france: F bre, A pic, A bur, F mao; england: F eng', [
      'F bre - eng',
      'A pic - bel',
      'A bur S A pic - bel',
      'F mao S F bre - eng',
      'F eng C A pic - bel',
    ]);
    expect(r.outcome('A pic - bel')).toBe('succeeded');
    expect(r.dislodged()).toEqual(['eng']);
    expect([r.at('bel'), r.at('pic'), r.nationAt('eng'), r.at('bre'), r.at('bur')]).toEqual([
      'A bel',
      undefined,
      'france',
      undefined,
      'A bur',
    ]);
  });

  it('6.G.4 kidnapping with a disrupted Convoy and an opposite Move', () => {
    const r = play('france: F bre, A pic, A bur, F mao; england: F eng, A bel', [
      'F bre - eng',
      'A pic - bel',
      'A bur S A pic - bel',
      'F mao S F bre - eng',
      'F eng C A pic - bel',
      'A bel - pic',
    ]);
    expect(r.outcome('A pic - bel')).toBe('succeeded');
    expect(r.dislodged()).toEqual(['bel', 'eng']);
    expect([r.nationAt('bel'), r.at('pic'), r.nationAt('eng')]).toEqual([
      'france',
      undefined,
      'france',
    ]);
  });

  it('6.G.5 swapping with intent', () => {
    const r = play('italy: A rom, F tys; turkey: A apu, F ion', [
      'A rom - apu',
      'F tys C A apu - rom',
      'A apu - rom',
      'F ion C A apu - rom',
    ]);
    expect(r.outcome('A rom - apu')).toBe('bounced');
    expect(r.outcome('A apu - rom')).toBe('bounced');
    expect([r.nationAt('rom'), r.nationAt('apu')]).toEqual(['italy', 'turkey']);
  });

  it('6.G.6 swapping with unintended intent', () => {
    const r = play(
      'england: A lvp, F eng; germany: A edi; france: F iri, F nth; russia: F nwg, F nao',
      [
        'A lvp - edi',
        'F eng C A lvp - edi',
        'A edi - lvp',
        'F iri H',
        'F nth H',
        'F nwg C A lvp - edi',
        'F nao C A lvp - edi',
      ],
    );
    expect(r.outcome('A lvp - edi')).toBe('bounced');
    expect(r.outcome('A edi - lvp')).toBe('bounced');
    expect([r.nationAt('lvp'), r.nationAt('edi')]).toEqual(['england', 'germany']);
  });

  it('6.G.7 swapping with illegal intent', () => {
    // The Fleet in the Gulf of Bothnia cannot reach Norway, and in any case the Army only goes
    // by Convoy when it says so: nothing moves.
    const r = play('england: F ska, F nwy; russia: A swe, F bot', [
      'F ska C A swe - nwy',
      'F nwy - swe',
      'A swe - nwy',
      'F bot C A swe - nwy',
    ]);
    expect(r.outcome('A swe - nwy')).toBe('bounced');
    expect(r.outcome('F nwy - swe')).toBe('bounced');
    expect([r.at('nwy'), r.at('swe'), r.at('ska'), r.at('bot')]).toEqual([
      'F nwy',
      'A swe',
      'F ska',
      'F bot',
    ]);
  });

  it('6.G.8 an explicit Convoy that is not there', () => {
    // ADR 0006: a Move "via convoy" with no unbroken chain fails; it does not fall back to land.
    const r = play('france: A bel; england: F nth, A hol', [
      'A bel - hol via convoy',
      'F nth - hel',
      'A hol - kie',
    ]);
    expect(r.outcome('A bel - hol via convoy')).toBe('failed');
    expect([r.at('bel'), r.at('hol'), r.at('hel'), r.at('kie')]).toEqual([
      'A bel',
      undefined,
      'F hel',
      'A kie',
    ]);
  });

  it('6.G.9 swapped or dislodged?', () => {
    // No "via convoy" in the Order: a land Move, so the Russian Army is dislodged, not swapped.
    const r = play('england: A nwy, F ska, F fin; russia: A swe', [
      'A nwy - swe',
      'F ska C A nwy - swe',
      'F fin S A nwy - swe',
      'A swe - nwy',
    ]);
    expect(r.outcome('A nwy - swe')).toBe('succeeded');
    expect(r.dislodged()).toEqual(['swe']);
    expect([r.nationAt('swe'), r.at('nwy'), r.at('ska'), r.at('fin')]).toEqual([
      'england',
      undefined,
      'F ska',
      'F fin',
    ]);
  });

  it('6.G.10 swapped or a head to head battle?', () => {
    // The Move to Sweden is explicitly convoyed, so it is not a head to head battle: the
    // Russian Army is dislodged but still bounces the French Fleet entering Norway.
    const r = play(
      'england: A nwy, F den, F fin; germany: F ska; russia: A swe, F bar; france: F nwg, F nth',
      [
        'A nwy - swe via convoy',
        'F den S A nwy - swe',
        'F fin S A nwy - swe',
        'F ska C A nwy - swe',
        'A swe - nwy',
        'F bar S A swe - nwy',
        'F nwg - nwy',
        'F nth S F nwg - nwy',
      ],
    );
    expect(r.outcome('A nwy - swe via convoy')).toBe('succeeded');
    expect(r.outcome('F nwg - nwy')).toBe('bounced');
    expect(r.dislodged()).toEqual(['swe']);
    expect([r.nationAt('swe'), r.at('nwy'), r.at('nwg')]).toEqual(['england', undefined, 'F nwg']);
  });

  it('6.G.11 a Convoy to an adjacent Province with a paradox', () => {
    // The Move from Sweden is a land Move, so the Convoy order has no effect and there is no
    // paradox: the Fleet in Norway is dislodged and the Fleet in Skagerrak is not.
    const r = play('england: F nwy, F nth; russia: A swe, F ska, F bar', [
      'F nwy S F nth - ska',
      'F nth - ska',
      'A swe - nwy',
      'F ska C A swe - nwy',
      'F bar S A swe - nwy',
    ]);
    expect(r.outcome('A swe - nwy')).toBe('succeeded');
    expect(r.outcome('F nth - ska')).toBe('bounced');
    expect(r.dislodged()).toEqual(['nwy']);
    expect([r.nationAt('nwy'), r.at('nth'), r.at('ska'), r.at('swe')]).toEqual([
      'russia',
      'F nth',
      'F ska',
      undefined,
    ]);
  });

  it('6.G.12 swapping two Units with two Convoys', () => {
    const r = play('england: A lvp, F nao, F nwg; germany: A edi, F nth, F eng, F iri', [
      'A lvp - edi via convoy',
      'F nao C A lvp - edi',
      'F nwg C A lvp - edi',
      'A edi - lvp via convoy',
      'F nth C A edi - lvp',
      'F eng C A edi - lvp',
      'F iri C A edi - lvp',
    ]);
    expect(r.outcome('A lvp - edi via convoy')).toBe('succeeded');
    expect(r.outcome('A edi - lvp via convoy')).toBe('succeeded');
    expect([r.nationAt('edi'), r.nationAt('lvp')]).toEqual(['england', 'germany']);
    expect(r.dislodged()).toEqual([]);
  });

  it('6.G.13 Support cut on an attack on itself via a Convoy', () => {
    const r = play('austria: F adr, A tri; italy: A ven, F alb', [
      'F adr C A tri - ven',
      'A tri - ven via convoy',
      'A ven S F alb - tri',
      'F alb - tri',
    ]);
    // The attack comes from Trieste, the Province the Support is aimed at, so it cannot cut.
    expect(r.outcome('A ven S F alb - tri')).toBe('succeeded');
    expect(r.outcome('A tri - ven via convoy')).toBe('dislodged');
    expect(r.dislodged()).toEqual(['tri']);
    expect([r.nationAt('tri'), r.at('ven'), r.at('adr')]).toEqual(['italy', 'A ven', 'F adr']);
  });

  it('6.G.14 bounce by a Convoy to an adjacent Province', () => {
    const r = play(
      'england: A nwy, F den, F fin; france: F nwg, F nth; germany: F ska; russia: A swe, F bar',
      [
        'A nwy - swe',
        'F den S A nwy - swe',
        'F fin S A nwy - swe',
        'F nwg - nwy',
        'F nth S F nwg - nwy',
        'F ska C A swe - nwy',
        'A swe - nwy via convoy',
        'F bar S A swe - nwy',
      ],
    );
    expect(r.outcome('A nwy - swe')).toBe('succeeded');
    expect(r.outcome('F nwg - nwy')).toBe('bounced');
    expect(r.dislodged()).toEqual(['swe']);
    expect([r.nationAt('swe'), r.at('nwy'), r.at('nwg')]).toEqual(['england', undefined, 'F nwg']);
  });

  it('6.G.15 bounce and dislodge with a double Convoy', () => {
    const r = play('england: F nth, A hol, A yor, A lon; france: F eng, A bel', [
      'F nth C A lon - bel',
      'A hol S A lon - bel',
      'A yor - lon',
      'A lon - bel via convoy',
      'F eng C A bel - lon',
      'A bel - lon via convoy',
    ]);
    expect(r.outcome('A lon - bel via convoy')).toBe('succeeded');
    expect(r.outcome('A yor - lon')).toBe('bounced');
    expect(r.dislodged()).toEqual(['bel']);
    expect([r.nationAt('bel'), r.at('yor'), r.at('lon')]).toEqual(['england', 'A yor', undefined]);
  });

  it('6.G.16 the two Units in one area bug, moving by Convoy', () => {
    const r = play('england: A nwy, A den, F bal, F nth; russia: A swe, F ska, F nwg', [
      'A nwy - swe',
      'A den S A nwy - swe',
      'F bal S A nwy - swe',
      'F nth - nwy',
      'A swe - nwy via convoy',
      'F ska C A swe - nwy',
      'F nwg S A swe - nwy',
    ]);
    expect(r.outcome('A nwy - swe')).toBe('succeeded');
    expect(r.outcome('A swe - nwy via convoy')).toBe('succeeded');
    expect(r.outcome('F nth - nwy')).toBe('bounced');
    expect([r.nationAt('swe'), r.nationAt('nwy'), r.at('nth')]).toEqual([
      'england',
      'russia',
      'F nth',
    ]);
  });

  it('6.G.17 the two Units in one area bug, moving over land', () => {
    const r = play('england: A nwy, A den, F bal, F ska, F nth; russia: A swe, F nwg', [
      'A nwy - swe via convoy',
      'A den S A nwy - swe',
      'F bal S A nwy - swe',
      'F ska C A nwy - swe',
      'F nth - nwy',
      'A swe - nwy',
      'F nwg S A swe - nwy',
    ]);
    expect(r.outcome('A nwy - swe via convoy')).toBe('succeeded');
    expect(r.outcome('A swe - nwy')).toBe('succeeded');
    expect(r.outcome('F nth - nwy')).toBe('bounced');
    expect([r.nationAt('swe'), r.nationAt('nwy'), r.at('nth')]).toEqual([
      'england',
      'russia',
      'F nth',
    ]);
  });

  it('6.G.18 the two Units in one area bug, with a double Convoy', () => {
    const r = play('england: F nth, A hol, A yor, A lon, A ruh; france: F eng, A bel, A wal', [
      'F nth C A lon - bel',
      'A hol S A lon - bel',
      'A yor - lon',
      'A lon - bel',
      'A ruh S A lon - bel',
      'F eng C A bel - lon',
      'A bel - lon',
      'A wal S A bel - lon',
    ]);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect(r.outcome('A bel - lon')).toBe('succeeded');
    expect(r.outcome('A yor - lon')).toBe('bounced');
    expect([r.nationAt('bel'), r.nationAt('lon'), r.at('yor')]).toEqual([
      'england',
      'france',
      'A yor',
    ]);
    expect(r.dislodged()).toEqual([]);
  });
});
