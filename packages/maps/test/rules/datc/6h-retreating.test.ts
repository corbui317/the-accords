import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate, formatOrder, legalOrders } from '@accords/engine';
import { stateFrom } from '@accords/engine/testing';
import { play, playFrom } from './helpers.js';

function retreatPhase(
  setup: string,
  dislodged: string,
  extra: { standoffs?: string[]; season?: 'spring' | 'autumn' } = {},
) {
  return stateFrom(europe, setup, {
    phase: 'retreats',
    season: extra.season ?? 'spring',
    dislodged,
    ...(extra.standoffs ? { standoffs: extra.standoffs } : {}),
  });
}

describe('After an orders Phase', () => {
  it('moves to a retreat Phase when a Unit was dislodged', () => {
    const r = play('austria: A tri; italy: A ven, A tyl', [
      'A ven - tri',
      'A tyl S A ven - tri',
      'A tri H',
    ]);
    expect([r.nextState.season, r.nextState.phase]).toEqual(['spring', 'retreats']);
    expect(r.nextState.dislodged).toEqual([
      { unit: { nation: 'austria', type: 'army', province: 'tri' }, from: 'ven' },
    ]);
    expect(r.nextState.units.map((u) => u.province).sort()).toEqual(['tri', 'tyl']);
  });

  it('lists the legal retreats of each dislodged Unit in the results', () => {
    const r = play('austria: A tri; italy: A ven, A tyl; russia: A gal; germany: A boh', [
      'A ven - tri',
      'A tyl S A ven - tri',
      'A gal - vie',
      'A boh - vie',
    ]);
    expect(r.results.dislodged).toHaveLength(1);
    const provinces = r.results.dislodged[0]?.retreats.map((d) => d.province).sort();
    expect(provinces).toEqual(['alb', 'bud', 'ser']);
  });

  it('goes straight to the next orders Phase when nobody was dislodged', () => {
    const r = play('austria: A tri; italy: A ven', ['A ven - tyl']);
    expect([r.nextState.season, r.nextState.phase]).toEqual(['autumn', 'orders']);
    expect(r.nextState.dislodged).toEqual([]);
  });
});

describe('DATC 6.H retreating', () => {
  it('6.H.1 Support is not allowed during a retreat Phase', () => {
    const state = retreatPhase(
      'austria: F alb; italy: A ven',
      'austria: F tri from ven; italy: F apu from nap',
    );
    const r = playFrom(state, ['F tri R adr', 'F alb S F tri - adr', 'F apu R adr']);
    expect(r.outcome('F alb S F tri - adr')).toBe('invalid');
    expect(r.outcome('F tri R adr')).toBe('disbanded');
    expect(r.outcome('F apu R adr')).toBe('disbanded');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['alb', 'ven']);
  });

  it('6.H.2 a retreating Unit cannot give Support', () => {
    const state = retreatPhase('austria: A ser; italy: A ven', 'austria: F tri from ven');
    const r = playFrom(state, ['F tri S A ser - alb']);
    expect(r.outcome('F tri S A ser - alb')).toBe('invalid');
    expect(r.nextState.units.some((u) => u.province === 'tri')).toBe(false);
  });

  it('6.H.3 a retreating Fleet cannot convoy', () => {
    const state = retreatPhase('italy: A nap, F tys', 'italy: F ion from gre');
    const r = playFrom(state, ['F ion C A nap - tun', 'A nap - tun via convoy']);
    expect(r.outcome('F ion C A nap - tun')).toBe('invalid');
    expect(r.outcome('A nap - tun via convoy')).toBe('invalid');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['nap', 'tys']);
  });

  it('6.H.4 Units that were not dislodged cannot move during a retreat Phase', () => {
    const state = retreatPhase('austria: A vie; italy: A ven', 'austria: A tri from ven');
    const r = playFrom(state, ['A vie - boh', 'A tri R alb']);
    expect(r.outcome('A vie - boh')).toBe('invalid');
    expect(r.outcome('A tri R alb')).toBe('succeeded');
    expect(r.nextState.units.map((u) => u.province).sort()).toEqual(['alb', 'ven', 'vie']);
  });

  it('6.H.5 a Unit may not retreat to the Province its attacker came from', () => {
    const state = retreatPhase('italy: A tyl', 'austria: A tri from ven');
    const r = playFrom(state, ['A tri R ven']);
    expect(r.outcome('A tri R ven')).toBe('invalid');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['tyl']);
  });

  it('6.H.6 a Unit may not retreat to a Province left empty by a standoff', () => {
    const state = retreatPhase('italy: A tyl, A ven', 'austria: A tri from ven', {
      standoffs: ['vie'],
    });
    const r = playFrom(state, ['A tri R vie']);
    expect(r.outcome('A tri R vie')).toBe('invalid');
    expect(r.reason('A tri R vie')).toMatch(/Vienna/);
  });

  it('6.H.7 two Units retreating to the same Province are both disbanded', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven; turkey: A bul from rum');
    const r = playFrom(state, ['A tri R ser', 'A bul R ser']);
    expect(r.outcome('A tri R ser')).toBe('disbanded');
    expect(r.outcome('A bul R ser')).toBe('disbanded');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['ven']);
  });

  it('6.H.8 three Units retreating to the same Province are all disbanded', () => {
    const state = retreatPhase(
      'italy: A ven',
      'austria: A tri from ven, A bud from vie; turkey: A bul from rum',
    );
    const r = playFrom(state, ['A tri R ser', 'A bul R ser', 'A bud R ser']);
    expect(r.results.orders.filter((o) => o.outcome === 'disbanded')).toHaveLength(3);
    expect(r.nextState.units.map((u) => u.province)).toEqual(['ven']);
  });

  it("6.H.9 a dislodged Unit does not make its attacker's Province contested", () => {
    const r = play('austria: A tri; italy: A ven, A tyl', [
      'A ven - tri',
      'A tyl S A ven - tri',
      'A tri - ven',
    ]);
    expect(r.dislodged()).toEqual(['tri']);
    expect(r.standoffs()).toEqual([]);
  });

  it("6.H.10 not retreating to the attacker's Province does not make it contested for others", () => {
    const state = retreatPhase('italy: A tyl, A apu', 'austria: A tri from ven, F adr from apu');
    const r = playFrom(state, ['A tri R alb', 'F adr R ven']);
    expect(r.outcome('A tri R alb')).toBe('succeeded');
    expect(r.outcome('F adr R ven')).toBe('succeeded');
  });

  it('6.H.11 a Unit dislodged by an Army that came by Convoy may retreat to where it came from', () => {
    const r = play('england: A nwy, F ska, F bot; russia: A swe', [
      'A nwy - swe via convoy',
      'F ska C A nwy - swe',
      'F bot S A nwy - swe',
      'A swe H',
    ]);
    expect(r.dislodged()).toEqual(['swe']);
    expect(r.results.dislodged[0]?.byConvoy).toBe(true);
    const provinces = r.results.dislodged[0]?.retreats.map((d) => d.province).sort();
    expect(provinces).toEqual(['den', 'fin', 'nwy']);
  });

  it("6.H.11 (by land) a Unit dislodged by a land attack may not retreat to the attacker's Province", () => {
    const r = play('england: A nwy, F bot; russia: A swe', [
      'A nwy - swe',
      'F bot S A nwy - swe',
      'A swe H',
    ]);
    const provinces = r.results.dislodged[0]?.retreats.map((d) => d.province).sort();
    expect(provinces).toEqual(['den', 'fin']);
  });

  it('6.H.13 retreat Orders are not accepted in an orders Phase', () => {
    const r = play('england: A lvp', ['A lvp R yor']);
    expect(r.outcome('A lvp R yor')).toBe('invalid');
    expect(r.at('lvp')).toBe('A lvp');
  });

  it('6.H.15 a Fleet cannot crawl to the other coast of a Province when retreating', () => {
    const state = retreatPhase('turkey: A con', 'russia: F bul/sc from rum');
    const r = playFrom(state, ['F bul/sc R bla']);
    expect(r.outcome('F bul/sc R bla')).toBe('invalid');
  });

  it('6.H.16 a Province left empty by a standoff is closed on both coasts', () => {
    const state = retreatPhase('italy: A naf', 'france: F mao from nao', { standoffs: ['spa'] });
    const r = playFrom(state, ['F mao R spa/nc']);
    expect(r.outcome('F mao R spa/nc')).toBe('invalid');
    const unit = state.dislodged[0]?.unit;
    if (!unit) throw new Error('no unit');
    const texts = legalOrders(europe, state, unit).map(formatOrder);
    expect(texts.some((t) => t.includes('spa'))).toBe(false);
    expect(texts).toContain('F mao R por');
    expect(texts).toContain('F mao D');
  });

  // Not restated yet: the DATC document could not be downloaded here, and these cases were
  // not written from uncertain memory. Listed by number so the gap stays visible.
  it.todo('6.H.12 retreating when dislodged by an adjacent convoy while trying to do the same');
  it.todo('6.H.14 no retreat with Support in the movement phase (covered by the Support rules)');
});

describe('Retreat orders', () => {
  it('disbands a dislodged Unit that has no Order', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven');
    const { results, nextState } = adjudicate(europe, state, []);
    expect(results.orders).toEqual([
      expect.objectContaining({ outcome: 'disbanded', implicit: true }),
    ]);
    expect(nextState.units.map((u) => u.province)).toEqual(['ven']);
    expect(nextState.dislodged).toEqual([]);
  });

  it('disbands a Unit that is ordered to disband', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven');
    const r = playFrom(state, ['A tri D']);
    expect(r.outcome('A tri D')).toBe('disbanded');
  });

  it('moves a Unit to a legal retreat and then goes on to the next orders Phase', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven');
    const r = playFrom(state, ['A tri R ser']);
    expect(r.at('ser')).toBe('A ser');
    expect([r.nextState.season, r.nextState.phase]).toEqual(['autumn', 'orders']);
    expect(r.nextState.standoffs).toEqual([]);
  });

  it('needs a coast when a Fleet could retreat to either coast', () => {
    const state = retreatPhase('italy: A naf', 'france: F mao from nao');
    expect(playFrom(state, ['F mao R spa']).outcome('F mao R spa')).toBe('invalid');
    expect(playFrom(state, ['F mao R spa/nc']).at('spa/nc')).toBe('F spa/nc');
  });

  it('ignores a coast named for an Army retreat, as a Move does', () => {
    const state = retreatPhase('france: A mun', 'germany: A ruh from mun');
    const r = playFrom(state, ['A ruh R bur/nc']);
    expect(r.outcome('A ruh R bur/nc')).toBe('succeeded');
    expect(r.at('bur')).toBe('A bur');
  });

  it('ignores a coast named for a Fleet retreat to a Province without coasts', () => {
    const state = retreatPhase('france: F mao', 'england: F eng from mao');
    const r = playFrom(state, ['F eng R lon/nc']);
    expect(r.outcome('F eng R lon/nc')).toBe('succeeded');
    expect(r.at('lon')).toBe('F lon');
  });

  it('rejects a retreat Order from another Nation', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven');
    const r = playFrom(state, ['italy: A tri R ser']);
    expect(r.outcome('A tri R ser')).toBe('invalid');
    expect(r.nextState.units.some((u) => u.province === 'ser')).toBe(false);
  });

  it('lists retreats and a disband through legalOrders', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven');
    const unit = state.dislodged[0]?.unit;
    if (!unit) throw new Error('no unit');
    const texts = legalOrders(europe, state, unit).map(formatOrder);
    expect(texts.sort()).toEqual([
      'A tri D',
      'A tri R alb',
      'A tri R bud',
      'A tri R ser',
      'A tri R tyl',
      'A tri R vie',
    ]);
  });

  it('only lists retreats that adjudicate accepts', () => {
    const state = retreatPhase('italy: A ven, A tyl', 'austria: A tri from ven');
    const unit = state.dislodged[0]?.unit;
    if (!unit) throw new Error('no unit');
    for (const order of legalOrders(europe, state, unit)) {
      const { results } = adjudicate(europe, state, [order]);
      const given = results.orders.find((r) => !r.implicit);
      expect(given?.outcome, formatOrder(order)).not.toBe('invalid');
    }
  });
});
