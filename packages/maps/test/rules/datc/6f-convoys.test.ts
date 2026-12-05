import { describe, expect, it } from 'vitest';
import { play } from './helpers.js';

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

  it('6.F.2 a convoyed Army can bounce like any other Move', () => {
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

  it('6.F.3 a convoyed Army can receive Support', () => {
    const r = play('england: F eng, A lon, F nth; france: A bel', [
      'F eng C A lon - bel',
      'A lon - bel',
      'F nth S A lon - bel',
      'A bel H',
    ]);
    expect(r.nationAt('bel')).toBe('england');
    expect(r.dislodged()).toEqual(['bel']);
  });

  it('6.F.4 an attacked convoying Fleet is not disrupted if it is not dislodged', () => {
    const r = play('england: A lon, F nth; germany: F ska', [
      'A lon - bel',
      'F nth C A lon - bel',
      'F ska - nth',
    ]);
    expect(r.at('bel')).toBe('A bel');
    expect(r.at('nth')).toBe('F nth');
  });

  it('6.F.5 a beleaguered convoying Fleet is not disrupted', () => {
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

  it('6.F.6 dislodging one Fleet of a multi-route convoy does not stop the Army', () => {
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

  it('6.F.7 a multi-route convoy survives when the other route is a foreign Fleet', () => {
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

  it('6.F.8 a multi-route convoy fails when every route is broken', () => {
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

  it('6.F.9 dislodging a convoying Fleet that is not on the route changes nothing', () => {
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

  it('6.F.11 a simple convoy paradox: the convoyed Move fails (Szykman rule)', () => {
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

  it('6.F.12 a simple convoy paradox with an additional convoy elsewhere', () => {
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

  // Not restated yet: the DATC document could not be downloaded here, and these cases were
  // not written from uncertain memory. Listed by number so the gap stays visible.
  it.todo('6.F.10 the unwanted alternative');
  it.todo('6.F.13 Pandin paradox');
  it.todo('6.F.14 Pandin extended paradox');
  it.todo('6.F.15 the betrayal paradox');
  it.todo('6.F.16 multi-route convoy disruption paradox');
  it.todo('6.F.17 unwanted multi-route convoy paradox');
  it.todo('6.F.18 Dad army convoy');
  it.todo('6.F.19 to 6.F.24 second order paradoxes');
});
