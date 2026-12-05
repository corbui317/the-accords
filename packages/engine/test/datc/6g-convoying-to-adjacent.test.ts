import { describe, expect, it } from 'vitest';
import { play } from './helpers.js';

describe('DATC 6.G convoying to adjacent Provinces', () => {
  it('6.G.1 two Units can swap places when one goes by Convoy', () => {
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

  it('6.G.2 a Convoy Order does not kidnap an Army that moves to an adjacent Province by land', () => {
    const r = play('england: A nwy; russia: A swe; germany: F ska', [
      'A nwy - swe',
      'A swe - nwy',
      'F ska C A swe - nwy',
    ]);
    expect(r.nationAt('nwy')).toBe('england');
    expect(r.nationAt('swe')).toBe('russia');
    expect(r.outcome('A nwy - swe')).toBe('bounced');
  });

  it('6.G.8 an explicit Convoy that is not there fails and the Army does not go by land', () => {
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

  // Not restated yet: the DATC document could not be downloaded here, and these cases were
  // not written from uncertain memory. Listed by number so the gap stays visible.
  it.todo('6.G.3 to 6.G.7 kidnapping with a disrupted convoy, swapping with intent');
  it.todo(
    '6.G.9 to 6.G.18 swapped or dislodged, double convoys and the two-units-in-one-area cases',
  );
});
