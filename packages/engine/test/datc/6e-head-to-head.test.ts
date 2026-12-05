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

  it('6.E.3 a Nation gets no help from its own Support in dislodging its own Unit', () => {
    const r = play('germany: A kie, A ber, A mun', [
      'A kie - ber',
      'A ber - kie',
      'A mun S A kie - ber',
    ]);
    expect(r.at('kie')).toBe('A kie');
    expect(r.at('ber')).toBe('A ber');
    expect(r.dislodged()).toEqual([]);
  });

  it.todo(
    '6.E.4 to 6.E.15 non-dislodged losers, beleaguered garrisons and the friendly head to head battle',
  );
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
