import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate, formatOrder, legalOrders, type GameState } from '@accords/engine';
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

function board(state: GameState): string[] {
  return state.units
    .map(
      (u) =>
        `${u.nation} ${u.type === 'army' ? 'A' : 'F'} ${u.province}${u.coast ? `/${u.coast}` : ''}`,
    )
    .sort();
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
  it('Support is not allowed during a retreat Phase, with a Fleet in Albania', () => {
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

  it('a retreating Unit cannot give Support', () => {
    const state = retreatPhase('austria: A ser; italy: A ven', 'austria: F tri from ven');
    const r = playFrom(state, ['F tri S A ser - alb']);
    expect(r.outcome('F tri S A ser - alb')).toBe('invalid');
    expect(r.nextState.units.some((u) => u.province === 'tri')).toBe(false);
  });

  it('a retreating Fleet cannot convoy', () => {
    const state = retreatPhase('italy: A nap, F tys', 'italy: F ion from gre');
    const r = playFrom(state, ['F ion C A nap - tun', 'A nap - tun via convoy']);
    expect(r.outcome('F ion C A nap - tun')).toBe('invalid');
    expect(r.outcome('A nap - tun via convoy')).toBe('invalid');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['nap', 'tys']);
  });

  it('Units that were not dislodged cannot move during a retreat Phase', () => {
    const state = retreatPhase('austria: A vie; italy: A ven', 'austria: A tri from ven');
    const r = playFrom(state, ['A vie - boh', 'A tri R alb']);
    expect(r.outcome('A vie - boh')).toBe('invalid');
    expect(r.outcome('A tri R alb')).toBe('succeeded');
    expect(r.nextState.units.map((u) => u.province).sort()).toEqual(['alb', 'ven', 'vie']);
  });

  it('a Unit may not retreat to the Province its attacker came from', () => {
    const state = retreatPhase('italy: A tyl', 'austria: A tri from ven');
    const r = playFrom(state, ['A tri R ven']);
    expect(r.outcome('A tri R ven')).toBe('invalid');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['tyl']);
  });

  it('a Unit may not retreat to a Province left empty by a standoff', () => {
    const state = retreatPhase('italy: A tyl, A ven', 'austria: A tri from ven', {
      standoffs: ['vie'],
    });
    const r = playFrom(state, ['A tri R vie']);
    expect(r.outcome('A tri R vie')).toBe('invalid');
    expect(r.reason('A tri R vie')).toMatch(/Vienna/);
  });

  it('two Units retreating to the same Province are both disbanded', () => {
    const state = retreatPhase('italy: A ven', 'austria: A tri from ven; turkey: A bul from rum');
    const r = playFrom(state, ['A tri R ser', 'A bul R ser']);
    expect(r.outcome('A tri R ser')).toBe('disbanded');
    expect(r.outcome('A bul R ser')).toBe('disbanded');
    expect(r.nextState.units.map((u) => u.province)).toEqual(['ven']);
  });

  it('three Units retreating to the same Province are all disbanded', () => {
    const state = retreatPhase(
      'italy: A ven',
      'austria: A tri from ven, A bud from vie; turkey: A bul from rum',
    );
    const r = playFrom(state, ['A tri R ser', 'A bul R ser', 'A bud R ser']);
    expect(r.results.orders.filter((o) => o.outcome === 'disbanded')).toHaveLength(3);
    expect(r.nextState.units.map((u) => u.province)).toEqual(['ven']);
  });

  it("a dislodged Unit does not make its attacker's Province contested", () => {
    const r = play('austria: A tri; italy: A ven, A tyl', [
      'A ven - tri',
      'A tyl S A ven - tri',
      'A tri - ven',
    ]);
    expect(r.dislodged()).toEqual(['tri']);
    expect(r.standoffs()).toEqual([]);
  });

  it("not retreating to the attacker's Province does not make it contested for others", () => {
    const state = retreatPhase('italy: A tyl, A apu', 'austria: A tri from ven, F adr from apu');
    const r = playFrom(state, ['A tri R alb', 'F adr R ven']);
    expect(r.outcome('A tri R alb')).toBe('succeeded');
    expect(r.outcome('F adr R ven')).toBe('succeeded');
  });

  it('a Unit dislodged by an Army that came by Convoy may retreat to where it came from', () => {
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

  it("a Unit dislodged by a land attack may not retreat to the attacker's Province", () => {
    const r = play('england: A nwy, F bot; russia: A swe', [
      'A nwy - swe',
      'F bot S A nwy - swe',
      'A swe H',
    ]);
    const provinces = r.results.dislodged[0]?.retreats.map((d) => d.province).sort();
    expect(provinces).toEqual(['den', 'fin']);
  });

  it('retreat Orders are not accepted in an orders Phase', () => {
    const r = play('england: A lvp', ['A lvp R yor']);
    expect(r.outcome('A lvp R yor')).toBe('invalid');
    expect(r.at('lvp')).toBe('A lvp');
  });

  it('a Fleet cannot crawl to the other coast of a Province when retreating', () => {
    const state = retreatPhase('turkey: A con', 'russia: F bul/sc from rum');
    const r = playFrom(state, ['F bul/sc R bla']);
    expect(r.outcome('F bul/sc R bla')).toBe('invalid');
  });

  it('a Province left empty by a standoff is closed on both coasts', () => {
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

  it('6.H.1 no Supports during a retreat', () => {
    const m = play('austria: F tri, A ser; turkey: F gre; italy: A ven, A tyl, F ion, F aeg', [
      'F tri H',
      'A ser H',
      'F gre H',
      'A ven S A tyl - tri',
      'A tyl - tri',
      'F ion - gre',
      'F aeg S F ion - gre',
    ]);
    expect(m.dislodged()).toEqual(['gre', 'tri']);
    const r = playFrom(m.nextState, ['F tri R alb', 'A ser S F tri - alb', 'F gre R alb']);
    expect(r.outcome('A ser S F tri - alb')).toBe('invalid');
    expect(r.outcome('F tri R alb')).toBe('disbanded');
    expect(r.outcome('F gre R alb')).toBe('disbanded');
    expect(board(r.nextState)).toEqual([
      'austria A ser',
      'italy A tri',
      'italy A ven',
      'italy F aeg',
      'italy F gre',
    ]);
  });

  it('6.H.2 no Supports from a retreating Unit', () => {
    const m = play(
      'england: A lvp, F yor, F nwy; germany: A kie, A ruh; russia: F edi, A swe, A fin, F hol',
      [
        'A lvp - edi',
        'F yor S A lvp - edi',
        'F nwy H',
        'A kie S A ruh - hol',
        'A ruh - hol',
        'F edi H',
        'A swe S A fin - nwy',
        'A fin - nwy',
        'F hol H',
      ],
    );
    expect(m.dislodged()).toEqual(['edi', 'hol', 'nwy']);
    const r = playFrom(m.nextState, ['F nwy R nth', 'F edi R nth', 'F hol S F edi - nth']);
    expect(r.outcome('F hol S F edi - nth')).toBe('invalid');
    expect(r.outcome('F nwy R nth')).toBe('disbanded');
    expect(r.outcome('F edi R nth')).toBe('disbanded');
    expect(board(r.nextState)).toEqual([
      'england A edi',
      'england F yor',
      'germany A hol',
      'germany A kie',
      'russia A nwy',
      'russia A swe',
    ]);
  });

  it('6.H.3 no Convoy during a retreat', () => {
    const m = play('england: F nth, A hol; germany: F kie, A ruh', [
      'F nth H',
      'A hol H',
      'F kie S A ruh - hol',
      'A ruh - hol',
    ]);
    expect(m.dislodged()).toEqual(['hol']);
    const r = playFrom(m.nextState, ['A hol R yor', 'F nth C A hol - yor']);
    expect(r.outcome('F nth C A hol - yor')).toBe('invalid');
    expect(r.outcome('A hol R yor')).toBe('invalid');
    expect(board(r.nextState)).toEqual(['england F nth', 'germany A hol', 'germany F kie']);
  });

  it('6.H.4 no other moves during a retreat', () => {
    const m = play('england: F nth, A hol; germany: F kie, A ruh', [
      'F nth H',
      'A hol H',
      'F kie S A ruh - hol',
      'A ruh - hol',
    ]);
    expect(m.dislodged()).toEqual(['hol']);
    const r = playFrom(m.nextState, ['A hol R bel', 'F nth R nwg']);
    expect(r.outcome('F nth R nwg')).toBe('invalid');
    expect(r.outcome('A hol R bel')).toBe('succeeded');
    expect(board(r.nextState)).toEqual([
      'england A bel',
      'england F nth',
      'germany A hol',
      'germany F kie',
    ]);
  });

  it('6.H.5 a Unit may not retreat to the area it is attacked from', () => {
    const m = play('russia: F con, F bla; turkey: F ank', [
      'F con S F bla - ank',
      'F bla - ank',
      'F ank H',
    ]);
    expect(m.dislodged()).toEqual(['ank']);
    const r = playFrom(m.nextState, ['F ank R bla']);
    expect(r.outcome('F ank R bla')).toBe('invalid');
    expect(board(r.nextState)).toEqual(['russia F ank', 'russia F con']);
  });

  it('6.H.6 a Unit may not retreat to a contested area', () => {
    const m = play('austria: A bud, A tri; germany: A mun, A sil; italy: A vie', [
      'A bud S A tri - vie',
      'A tri - vie',
      'A mun - boh',
      'A sil - boh',
      'A vie H',
    ]);
    expect(m.dislodged()).toEqual(['vie']);
    const r = playFrom(m.nextState, ['A vie R boh']);
    expect(r.outcome('A vie R boh')).toBe('invalid');
    expect(board(r.nextState)).toEqual([
      'austria A bud',
      'austria A vie',
      'germany A mun',
      'germany A sil',
    ]);
  });

  it('6.H.7 multiple retreats to the same area disband the Units', () => {
    const m = play('austria: A bud, A tri; germany: A mun, A sil; italy: A vie, A boh', [
      'A bud S A tri - vie',
      'A tri - vie',
      'A mun S A sil - boh',
      'A sil - boh',
      'A vie H',
      'A boh H',
    ]);
    expect(m.dislodged()).toEqual(['boh', 'vie']);
    const r = playFrom(m.nextState, ['A vie R tyl', 'A boh R tyl']);
    expect(r.outcome('A vie R tyl')).toBe('disbanded');
    expect(r.outcome('A boh R tyl')).toBe('disbanded');
    expect(board(r.nextState)).toEqual([
      'austria A bud',
      'austria A vie',
      'germany A boh',
      'germany A mun',
    ]);
  });

  it('6.H.8 a triple retreat to the same area disbands the Units', () => {
    const m = play(
      'england: A lvp, F yor, F nwy; germany: A kie, A ruh; russia: F edi, A swe, A fin, F hol',
      [
        'A lvp - edi',
        'F yor S A lvp - edi',
        'F nwy H',
        'A kie S A ruh - hol',
        'A ruh - hol',
        'F edi H',
        'A swe S A fin - nwy',
        'A fin - nwy',
        'F hol H',
      ],
    );
    expect(m.dislodged()).toEqual(['edi', 'hol', 'nwy']);
    const r = playFrom(m.nextState, ['F nwy R nth', 'F edi R nth', 'F hol R nth']);
    expect(r.results.orders.filter((o) => o.outcome === 'disbanded')).toHaveLength(3);
    expect(board(r.nextState)).toEqual([
      'england A edi',
      'england F yor',
      'germany A hol',
      'germany A kie',
      'russia A nwy',
      'russia A swe',
    ]);
  });

  it('6.H.9 a dislodged Unit does not make the attacker area contested', () => {
    const m = play('england: F hel, F den; germany: A ber, F kie, A sil; russia: A pru', [
      'F hel - kie',
      'F den S F hel - kie',
      'A ber - pru',
      'F kie H',
      'A sil S A ber - pru',
      'A pru - ber',
    ]);
    expect(m.dislodged()).toEqual(['kie', 'pru']);
    const r = playFrom(m.nextState, ['F kie R ber']);
    expect(r.outcome('F kie R ber')).toBe('succeeded');
    expect(board(r.nextState)).toEqual([
      'england F den',
      'england F kie',
      'germany A pru',
      'germany A sil',
      'germany F ber',
    ]);
  });

  it('6.H.10 not retreating to the attacker does not make the area contested', () => {
    const m = play('england: A kie; germany: A ber, A mun, A pru; russia: A war, A sil', [
      'A kie H',
      'A ber - kie',
      'A mun S A ber - kie',
      'A pru H',
      'A war - pru',
      'A sil S A war - pru',
    ]);
    expect(m.dislodged()).toEqual(['kie', 'pru']);
    const r = playFrom(m.nextState, ['A kie R ber', 'A pru R ber']);
    expect(r.outcome('A kie R ber')).toBe('invalid');
    expect(r.outcome('A pru R ber')).toBe('succeeded');
    expect(board(r.nextState)).toEqual([
      'germany A ber',
      'germany A kie',
      'germany A mun',
      'russia A pru',
      'russia A sil',
    ]);
  });

  it('6.H.11 retreat when dislodged by an adjacent Convoy', () => {
    // ADR 0006: the Province the Army came from is not on the Fleets' route, so it is open.
    const m = play('france: A gas, A bur, F mao, F wes, F gol; italy: A mar', [
      'A gas - mar via convoy',
      'A bur S A gas - mar',
      'F mao C A gas - mar',
      'F wes C A gas - mar',
      'F gol C A gas - mar',
      'A mar H',
    ]);
    expect(m.dislodged()).toEqual(['mar']);
    const r = playFrom(m.nextState, ['A mar R gas']);
    expect(r.outcome('A mar R gas')).toBe('succeeded');
    expect(board(r.nextState)).toEqual([
      'france A bur',
      'france A mar',
      'france F gol',
      'france F mao',
      'france F wes',
      'italy A gas',
    ]);
  });

  it('6.H.12 retreat when dislodged by an adjacent Convoy while trying to do the same', () => {
    const m = play(
      'england: A lvp, F iri, F eng, F nth; france: F bre, F mao; ' +
        'russia: A edi, F nwg, F nao, A cly',
      [
        'A lvp - edi via convoy',
        'F iri C A lvp - edi',
        'F eng C A lvp - edi',
        'F nth C A lvp - edi',
        'F bre - eng',
        'F mao S F bre - eng',
        'A edi - lvp via convoy',
        'F nwg C A edi - lvp',
        'F nao C A edi - lvp',
        'A cly S A edi - lvp',
      ],
    );
    expect(m.dislodged()).toEqual(['eng', 'lvp']);
    expect(m.outcome('A lvp - edi via convoy')).toBe('dislodged');
    const r = playFrom(m.nextState, ['A lvp R edi', 'F eng D']);
    expect(r.outcome('A lvp R edi')).toBe('succeeded');
    expect(r.outcome('F eng D')).toBe('disbanded');
    expect(board(r.nextState)).toEqual([
      'england A edi',
      'england F iri',
      'england F nth',
      'france F eng',
      'france F mao',
      'russia A cly',
      'russia A lvp',
      'russia F nao',
      'russia F nwg',
    ]);
  });

  it('6.H.13 no retreat with a Convoy ordered in the main phase', () => {
    const m = play('england: A pic, F eng; france: A par, A bre', [
      'A pic H',
      'F eng C A pic - lon',
      'A par - pic',
      'A bre S A par - pic',
    ]);
    expect(m.dislodged()).toEqual(['pic']);
    const r = playFrom(m.nextState, ['A pic R lon']);
    expect(r.outcome('A pic R lon')).toBe('invalid');
    expect(board(r.nextState)).toEqual(['england F eng', 'france A bre', 'france A pic']);
  });

  it('6.H.14 no retreat with Support given in the main phase', () => {
    const m = play('england: A pic, F eng; france: A par, A bre, A bur; germany: A mun, A mar', [
      'A pic H',
      'F eng S A pic - bel',
      'A par - pic',
      'A bre S A par - pic',
      'A bur H',
      'A mun S A mar - bur',
      'A mar - bur',
    ]);
    expect(m.dislodged()).toEqual(['bur', 'pic']);
    const r = playFrom(m.nextState, ['A pic R bel', 'A bur R bel']);
    expect(r.outcome('A pic R bel')).toBe('disbanded');
    expect(r.outcome('A bur R bel')).toBe('disbanded');
    expect(board(r.nextState)).toEqual([
      'england F eng',
      'france A bre',
      'france A pic',
      'germany A bur',
      'germany A mun',
    ]);
  });

  it('6.H.15 no coastal crawl in a retreat', () => {
    const m = play('england: F por; france: F spa/sc, F mao', [
      'F por H',
      'F spa/sc - por',
      'F mao S F spa/sc - por',
    ]);
    expect(m.dislodged()).toEqual(['por']);
    const r = playFrom(m.nextState, ['F por R spa/nc']);
    expect(r.outcome('F por R spa/nc')).toBe('invalid');
    expect(board(r.nextState)).toEqual(['france F mao', 'france F por']);
  });

  it('6.H.16 contested for both coasts', () => {
    const m = play('france: F mao, F gas, F wes; italy: F tun, F tys', [
      'F mao - spa/nc',
      'F gas - spa/nc',
      'F wes H',
      'F tun S F tys - wes',
      'F tys - wes',
    ]);
    expect(m.dislodged()).toEqual(['wes']);
    const r = playFrom(m.nextState, ['F wes R spa/sc']);
    expect(r.outcome('F wes R spa/sc')).toBe('invalid');
    expect(board(r.nextState)).toEqual([
      'france F gas',
      'france F mao',
      'italy F tun',
      'italy F wes',
    ]);
  });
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
