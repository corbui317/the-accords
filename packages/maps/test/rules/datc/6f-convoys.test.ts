import { describe, expect, it } from 'vitest';
import { play, playFrom } from './helpers.ts';

describe('DATC 6.F convoys', () => {
  it('6.F.1 a Fleet in a coastal Province cannot convoy', () => {
    const r = play('turkey: A gre, F aeg, F con, F bla', [
      'A gre - sev',
      'F aeg C A gre - sev',
      'F con C A gre - sev',
      'F bla C A gre - sev',
    ]);
    expect(r.outcome('F con C A gre - sev')).toBe('invalid');
    expect(r.at('gre')).toBe('A gre');
    expect(r.at('sev')).toBeUndefined();
  });

  it('6.F.2 an Army being convoyed bounces like any other Army', () => {
    const r = play('england: F eng, A lon; france: A par', [
      'F eng C A lon - bre',
      'A lon - bre',
      'A par - bre',
    ]);
    expect(r.outcome('F eng C A lon - bre')).toBe('succeeded');
    expect(r.outcome('A lon - bre')).toBe('bounced');
    expect(r.outcome('A par - bre')).toBe('bounced');
    expect([r.at('eng'), r.at('lon'), r.at('par')]).toEqual(['F eng', 'A lon', 'A par']);
  });

  it('6.F.3 an Army being convoyed can receive Support', () => {
    const r = play('england: F eng, A lon, F mao; france: A par', [
      'F eng C A lon - bre',
      'A lon - bre',
      'F mao S A lon - bre',
      'A par - bre',
    ]);
    expect(r.outcome('A lon - bre')).toBe('succeeded');
    expect(r.outcome('A par - bre')).toBe('bounced');
    expect([r.at('bre'), r.at('lon'), r.at('par')]).toEqual(['A bre', undefined, 'A par']);
  });

  it('6.F.4 an attacked Convoy is not disrupted', () => {
    const r = play('england: F nth, A lon; germany: F ska', [
      'F nth C A lon - hol',
      'A lon - hol',
      'F ska - nth',
    ]);
    expect(r.outcome('A lon - hol')).toBe('succeeded');
    expect(r.outcome('F ska - nth')).toBe('bounced');
    expect([r.at('nth'), r.at('lon'), r.at('hol'), r.at('ska')]).toEqual([
      'F nth',
      undefined,
      'A hol',
      'F ska',
    ]);
  });

  it('6.F.5 a beleaguered Convoy is not disrupted', () => {
    const r = play('england: F nth, A lon; france: F eng, F bel; germany: F ska, F den', [
      'F nth C A lon - hol',
      'A lon - hol',
      'F eng - nth',
      'F bel S F eng - nth',
      'F ska - nth',
      'F den S F ska - nth',
    ]);
    expect(r.outcome('A lon - hol')).toBe('succeeded');
    expect(r.outcome('F eng - nth')).toBe('bounced');
    expect(r.outcome('F ska - nth')).toBe('bounced');
    expect([r.at('nth'), r.at('eng'), r.at('ska'), r.at('hol'), r.at('lon')]).toEqual([
      'F nth',
      'F eng',
      'F ska',
      'A hol',
      undefined,
    ]);
    expect(r.dislodged()).toEqual([]);
  });

  it('6.F.6 a dislodged Convoy does not cut Support', () => {
    const r = play(
      'england: F nth, A lon; germany: A hol, A bel, F hel, F ska; france: A pic, A bur',
      [
        'F nth C A lon - hol',
        'A lon - hol',
        'A hol S A bel',
        'A bel S A hol',
        'F hel S F ska - nth',
        'F ska - nth',
        'A pic - bel',
        'A bur S A pic - bel',
      ],
    );
    expect(r.dislodged()).toEqual(['nth']);
    expect(r.outcome('A lon - hol')).toBe('failed');
    expect(r.outcome('A bel S A hol')).toBe('cut');
    expect(r.outcome('A pic - bel')).toBe('bounced');
    expect([r.at('lon'), r.nationAt('nth'), r.at('hol'), r.at('bel'), r.at('pic')]).toEqual([
      'A lon',
      'germany',
      'A hol',
      'A bel',
      'A pic',
    ]);
  });

  it('6.F.7 a dislodged Convoy does not make the destination contested', () => {
    const r = play('england: F nth, A lon; germany: F hel, F ska', [
      'F nth C A lon - hol',
      'A lon - hol',
      'F hel S F ska - nth',
      'F ska - nth',
    ]);
    expect(r.dislodged()).toEqual(['nth']);
    expect(r.at('lon')).toBe('A lon');
    expect(r.nationAt('nth')).toBe('germany');
    expect(r.standoffs()).toEqual([]);
    // Holland is not contested, so the dislodged Fleet may retreat there.
    const retreat = playFrom(r.nextState, ['F nth R hol']);
    expect(retreat.at('hol')).toBe('F hol');
    expect(retreat.nationAt('nth')).toBe('germany');
  });

  it('6.F.8 a dislodged Convoy does not cause a bounce', () => {
    const r = play('england: F nth, A lon; germany: F hel, F ska, A bel', [
      'F nth C A lon - hol',
      'A lon - hol',
      'F hel S F ska - nth',
      'F ska - nth',
      'A bel - hol',
    ]);
    expect(r.dislodged()).toEqual(['nth']);
    expect(r.outcome('A bel - hol')).toBe('succeeded');
    expect([r.at('lon'), r.nationAt('nth'), r.at('hol')]).toEqual(['A lon', 'germany', 'A hol']);
  });

  it('6.F.9 dislodging one Fleet of a multi-route Convoy', () => {
    const r = play('england: F eng, F nth, A lon; france: F bre, F mao', [
      'F eng C A lon - bel',
      'F nth C A lon - bel',
      'A lon - bel',
      'F bre S F mao - eng',
      'F mao - eng',
    ]);
    expect(r.dislodged()).toEqual(['eng']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect([r.nationAt('eng'), r.at('nth'), r.at('bre'), r.at('bel')]).toEqual([
      'france',
      'F nth',
      'F bre',
      'A bel',
    ]);
  });

  it('6.F.10 dislodging one Fleet of a multi-route Convoy that includes a foreign Fleet', () => {
    const r = play('england: F nth, A lon; germany: F eng; france: F bre, F mao', [
      'F nth C A lon - bel',
      'A lon - bel',
      'F eng C A lon - bel',
      'F bre S F mao - eng',
      'F mao - eng',
    ]);
    expect(r.dislodged()).toEqual(['eng']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect([r.at('nth'), r.nationAt('eng'), r.at('bel')]).toEqual(['F nth', 'france', 'A bel']);
  });

  it('6.F.11 dislodging a multi-route Convoy that has only foreign Fleets', () => {
    const r = play('england: A lon; germany: F eng; russia: F nth; france: F bre, F mao', [
      'A lon - bel',
      'F eng C A lon - bel',
      'F nth C A lon - bel',
      'F bre S F mao - eng',
      'F mao - eng',
    ]);
    expect(r.dislodged()).toEqual(['eng']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect([r.nationAt('eng'), r.at('nth'), r.at('bel')]).toEqual(['france', 'F nth', 'A bel']);
  });

  it('6.F.12 dislodging a convoying Fleet that is not on the route', () => {
    const r = play('england: F eng, A lon, F iri; france: F nao, F mao', [
      'F eng C A lon - bel',
      'A lon - bel',
      'F iri C A lon - bel',
      'F nao S F mao - iri',
      'F mao - iri',
    ]);
    expect(r.dislodged()).toEqual(['iri']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect([r.at('eng'), r.nationAt('iri'), r.at('bel')]).toEqual(['F eng', 'france', 'A bel']);
  });

  it('6.F.13 the unwanted alternative: the Army arrives and the Fleet is dislodged', () => {
    // Germany's attack on the North Sea only works if England's Convoy goes through France's
    // Fleet, which is not dislodged, so the Army lands in Belgium all the same.
    const r = play('england: A lon, F nth; france: F eng; germany: F hol, F den', [
      'A lon - bel',
      'F nth C A lon - bel',
      'F eng C A lon - bel',
      'F hol S F den - nth',
      'F den - nth',
    ]);
    expect(r.dislodged()).toEqual(['nth']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect([r.at('bel'), r.at('eng'), r.nationAt('nth'), r.at('hol')]).toEqual([
      'A bel',
      'F eng',
      'germany',
      'F hol',
    ]);
  });

  it('a convoyed Army into Belgium can bounce like any other Move', () => {
    const r = play('england: F eng, A lon; france: A pic', [
      'F eng C A lon - bel',
      'A lon - bel',
      'A pic - bel',
    ]);
    expect(r.at('lon')).toBe('A lon');
    expect(r.at('pic')).toBe('A pic');
    expect(r.at('bel')).toBeUndefined();
    expect(r.outcome('A lon - bel')).toBe('bounced');
  });

  it('a convoyed Army into Belgium can receive Support', () => {
    const r = play('england: F eng, A lon, F nth; france: A bel', [
      'F eng C A lon - bel',
      'A lon - bel',
      'F nth S A lon - bel',
      'A bel H',
    ]);
    expect(r.nationAt('bel')).toBe('england');
    expect(r.dislodged()).toEqual(['bel']);
  });

  it('an attacked convoying Fleet that is not dislodged does not disrupt the Convoy', () => {
    const r = play('england: A lon, F nth; germany: F ska', [
      'A lon - bel',
      'F nth C A lon - bel',
      'F ska - nth',
    ]);
    expect(r.at('bel')).toBe('A bel');
    expect(r.at('nth')).toBe('F nth');
  });

  it('a beleaguered convoying Fleet in the North Sea is not disrupted', () => {
    const r = play('england: A lon, F nth; france: F eng, F hol; germany: F hel, F den', [
      'A lon - bel',
      'F nth C A lon - bel',
      'F eng - nth',
      'F hol S F eng - nth',
      'F hel - nth',
      'F den S F hel - nth',
    ]);
    expect(r.at('nth')).toBe('F nth');
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect(r.dislodged()).toEqual([]);
  });

  it('dislodging one Fleet of a multi-route Convoy does not stop the Army', () => {
    const r = play('england: A lon, F eng, F nth; france: F bre, F mao', [
      'A lon - bel',
      'F eng C A lon - bel',
      'F nth C A lon - bel',
      'F bre - eng',
      'F mao S F bre - eng',
    ]);
    expect(r.dislodged()).toEqual(['eng']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
    expect(r.at('bel')).toBe('A bel');
  });

  it('a multi-route Convoy survives when the dislodged Fleet is a foreign one', () => {
    const r = play('england: A lon, F eng; germany: F nth; france: F bre, F mao', [
      'A lon - bel',
      'F eng C A lon - bel',
      'germany: F nth C A lon - bel',
      'F bre - eng',
      'F mao S F bre - eng',
    ]);
    expect(r.dislodged()).toEqual(['eng']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
  });

  it('a multi-route Convoy fails when every route is broken', () => {
    const r = play('england: A lon, F eng, F nth; france: F bre, F mao; germany: F hel, F den', [
      'A lon - bel',
      'F eng C A lon - bel',
      'F nth C A lon - bel',
      'F bre - eng',
      'F mao S F bre - eng',
      'F hel - nth',
      'F den S F hel - nth',
    ]);
    expect(r.dislodged()).toEqual(['eng', 'nth']);
    expect(r.outcome('A lon - bel')).toBe('failed');
    expect(r.at('lon')).toBe('A lon');
  });

  it('dislodging a convoying Fleet that is not on the route changes nothing', () => {
    const r = play('england: A lon, F eng, F iri; france: F mao, F nao', [
      'A lon - bel',
      'F eng C A lon - bel',
      'F iri C A lon - bel',
      'F mao - iri',
      'F nao S F mao - iri',
    ]);
    expect(r.dislodged()).toEqual(['iri']);
    expect(r.outcome('A lon - bel')).toBe('succeeded');
  });

  it('6.F.14 a simple convoy paradox: the convoyed Move fails (Szykman rule)', () => {
    const r = play('england: F lon, F wal; france: A bre, F eng', [
      'F lon S F wal - eng',
      'F wal - eng',
      'A bre - lon',
      'F eng C A bre - lon',
    ]);
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.at('bre')).toBe('A bre');
    expect(r.nationAt('eng')).toBe('england');
    expect(r.dislodged()).toEqual(['eng']);
  });

  it('6.F.15 a simple convoy paradox with an additional convoy elsewhere', () => {
    const r = play('england: F lon, F wal; france: A bre, F eng; italy: A naf, F mao, F iri', [
      'F lon S F wal - eng',
      'F wal - eng',
      'A bre - lon',
      'F eng C A bre - lon',
      'A naf - wal',
      'F mao C A naf - wal',
      'F iri C A naf - wal',
    ]);
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.nationAt('eng')).toBe('england');
    expect(r.nationAt('wal')).toBe('italy');
    expect(r.dislodged()).toEqual(['eng']);
  });

  it('order does not matter in a convoy paradox', () => {
    const lines = ['F lon S F wal - eng', 'F wal - eng', 'A bre - lon', 'F eng C A bre - lon'];
    const a = play('england: F lon, F wal; france: A bre, F eng', lines);
    const b = play('england: F lon, F wal; france: A bre, F eng', [...lines].reverse());
    expect(b.nextState).toEqual(a.nextState);
  });

  it('a paradox through a cut Support: the convoyed Move fails and the Support stands', () => {
    // The convoyed Army would cut the Support that lets the North Sea fleet be attacked
    // evenly, but the Army only arrives if the North Sea fleet survives.
    const r = play('england: A lon, F nth; france: F eng, F bel; germany: F hel, F den', [
      'A lon - bel',
      'F nth C A lon - bel',
      'F eng - nth',
      'F bel S F eng - nth',
      'F hel - nth',
      'F den S F hel - nth',
    ]);
    expect(r.outcome('A lon - bel')).toBe('failed');
    expect(r.outcome('F bel S F eng - nth')).toBe('succeeded');
    expect(r.at('lon')).toBe('A lon');
    expect(r.at('nth')).toBe('F nth');
    expect(r.dislodged()).toEqual([]);
  });

  it('6.F.16 Pandin paradox: a third Fleet joins the attack and the Convoy is disrupted', () => {
    const r = play('england: F lon, F wal; france: A bre, F eng; germany: F nth, F bel', [
      'F lon S F wal - eng',
      'F wal - eng',
      'A bre - lon',
      'F eng C A bre - lon',
      'F nth S F bel - eng',
      'F bel - eng',
    ]);
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.outcome('F wal - eng')).toBe('bounced');
    expect(r.outcome('F bel - eng')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(['lon', 'wal', 'bre', 'eng', 'nth', 'bel'].map((p) => r.at(p))).toEqual([
      'F lon',
      'F wal',
      'A bre',
      'F eng',
      'F nth',
      'F bel',
    ]);
  });

  it('6.F.17 Pandin extended paradox: a Support for the convoyed Army changes nothing', () => {
    const r = play('england: F lon, F wal; france: A bre, F eng, F yor; germany: F nth, F bel', [
      'F lon S F wal - eng',
      'F wal - eng',
      'A bre - lon',
      'F eng C A bre - lon',
      'F yor S A bre - lon',
      'F nth S F bel - eng',
      'F bel - eng',
    ]);
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.outcome('F wal - eng')).toBe('bounced');
    expect(r.outcome('F bel - eng')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(['lon', 'wal', 'bre', 'eng', 'yor', 'nth', 'bel'].map((p) => r.at(p))).toEqual([
      'F lon',
      'F wal',
      'A bre',
      'F eng',
      'F yor',
      'F nth',
      'F bel',
    ]);
  });

  it('6.F.18 the betrayal paradox: Support for the Convoy from the Army own side is not cut', () => {
    // Szykman rule (ADR 0006): the convoyed Move fails, nobody is dislodged.
    const r = play('england: F nth, A lon, F eng; france: F bel; germany: F hel, F ska', [
      'F nth C A lon - bel',
      'A lon - bel',
      'F eng S A lon - bel',
      'F bel S F nth',
      'F hel S F ska - nth',
      'F ska - nth',
    ]);
    expect(r.outcome('A lon - bel')).toBe('failed');
    expect(r.outcome('F ska - nth')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(['nth', 'lon', 'eng', 'bel', 'hel', 'ska'].map((p) => r.at(p))).toEqual([
      'F nth',
      'A lon',
      'F eng',
      'F bel',
      'F hel',
      'F ska',
    ]);
  });

  it('6.F.19 the multi-route convoy disruption paradox', () => {
    const r = play('france: A tun, F tys, F ion; italy: F nap, F rom', [
      'A tun - nap',
      'F tys C A tun - nap',
      'F ion C A tun - nap',
      'F nap S F rom - tys',
      'F rom - tys',
    ]);
    expect(r.outcome('A tun - nap')).toBe('bounced');
    expect(r.outcome('F nap S F rom - tys')).toBe('cut');
    expect(r.outcome('F rom - tys')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(['tun', 'tys', 'ion', 'nap', 'rom'].map((p) => r.at(p))).toEqual([
      'A tun',
      'F tys',
      'F ion',
      'F nap',
      'F rom',
    ]);
  });

  it('6.F.20 the unwanted multi-route convoy paradox', () => {
    const r = play('france: A tun, F tys; italy: F nap, F ion; turkey: F aeg, F eas', [
      'A tun - nap',
      'F tys C A tun - nap',
      'F nap S F ion',
      'F ion C A tun - nap',
      'F aeg S F eas - ion',
      'F eas - ion',
    ]);
    expect(r.outcome('A tun - nap')).toBe('bounced');
    expect(r.outcome('F nap S F ion')).toBe('cut');
    expect(r.dislodged()).toEqual(['ion']);
    expect(['tun', 'tys', 'nap', 'aeg'].map((p) => r.at(p))).toEqual([
      'A tun',
      'F tys',
      'F nap',
      'F aeg',
    ]);
    expect(r.nationAt('ion')).toBe('turkey');
  });

  it("6.F.21 Dad's Army convoy", () => {
    const r = play(
      'russia: A edi, F nwg, A nwy; france: F iri, F mao; england: A lvp, F nao, F cly',
      [
        'A edi S A nwy - cly',
        'F nwg C A nwy - cly',
        'A nwy - cly',
        'F iri S F mao - nao',
        'F mao - nao',
        'A lvp - cly via convoy',
        'F nao C A lvp - cly',
        'F cly S F nao',
      ],
    );
    expect(r.outcome('A nwy - cly')).toBe('succeeded');
    expect(r.outcome('F mao - nao')).toBe('succeeded');
    expect(r.outcome('A lvp - cly via convoy')).toBe('failed');
    expect(r.dislodged()).toEqual(['cly', 'nao']);
    expect(['edi', 'nwg', 'cly', 'iri', 'lvp'].map((p) => r.at(p))).toEqual([
      'A edi',
      'F nwg',
      'A cly',
      'F iri',
      'A lvp',
    ]);
    expect(r.nationAt('nao')).toBe('france');
  });

  it('6.F.22 second order paradox with two resolutions', () => {
    const r = play(
      'england: F edi, F lon; france: A bre, F eng; germany: F bel, F pic; russia: A nwy, F nth',
      [
        'F edi - nth',
        'F lon S F edi - nth',
        'A bre - lon',
        'F eng C A bre - lon',
        'F bel S F pic - eng',
        'F pic - eng',
        'A nwy - bel',
        'F nth C A nwy - bel',
      ],
    );
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.outcome('A nwy - bel')).toBe('failed');
    expect(r.dislodged()).toEqual(['eng', 'nth']);
    expect(['lon', 'bre', 'bel', 'nwy'].map((p) => r.at(p))).toEqual([
      'F lon',
      'A bre',
      'F bel',
      'A nwy',
    ]);
    expect([r.nationAt('eng'), r.nationAt('nth')]).toEqual(['germany', 'england']);
  });

  it('6.F.23 second order paradox with two exclusive convoys', () => {
    const r = play(
      'england: F edi, F yor; france: A bre, F eng; germany: F bel, F lon; ' +
        'italy: F mao, F iri; russia: A nwy, F nth',
      [
        'F edi - nth',
        'F yor S F edi - nth',
        'A bre - lon',
        'F eng C A bre - lon',
        'F bel S F eng',
        'F lon S F nth',
        'F mao - eng',
        'F iri S F mao - eng',
        'A nwy - bel',
        'F nth C A nwy - bel',
      ],
    );
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.outcome('A nwy - bel')).toBe('failed');
    expect(r.outcome('F edi - nth')).toBe('bounced');
    expect(r.outcome('F mao - eng')).toBe('bounced');
    expect(r.dislodged()).toEqual([]);
    expect(
      ['edi', 'yor', 'bre', 'eng', 'bel', 'lon', 'mao', 'iri', 'nwy', 'nth'].map((p) => r.at(p)),
    ).toEqual([
      'F edi',
      'F yor',
      'A bre',
      'F eng',
      'F bel',
      'F lon',
      'F mao',
      'F iri',
      'A nwy',
      'F nth',
    ]);
  });

  it('6.F.24 second order paradox with no resolution', () => {
    const r = play(
      'england: F edi, F lon, F iri, F mao; france: A bre, F eng, F bel; russia: A nwy, F nth',
      [
        'F edi - nth',
        'F lon S F edi - nth',
        'F iri - eng',
        'F mao S F iri - eng',
        'A bre - lon',
        'F eng C A bre - lon',
        'F bel S F eng',
        'A nwy - bel',
        'F nth C A nwy - bel',
      ],
    );
    expect(r.outcome('A bre - lon')).toBe('failed');
    expect(r.outcome('A nwy - bel')).toBe('failed');
    expect(r.outcome('F iri - eng')).toBe('bounced');
    expect(r.dislodged()).toEqual(['nth']);
    expect(['lon', 'iri', 'mao', 'bre', 'eng', 'bel', 'nwy'].map((p) => r.at(p))).toEqual([
      'F lon',
      'F iri',
      'F mao',
      'A bre',
      'F eng',
      'F bel',
      'A nwy',
    ]);
    expect(r.nationAt('nth')).toBe('england');
  });
});
