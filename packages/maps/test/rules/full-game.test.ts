import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate, initialState, type GameState } from '@accords/engine';
import { orders } from '@accords/engine/testing';

/** A scripted Game on the Europe Map: each step names the Orders in the short notation. */
class ScriptedGame {
  state: GameState = initialState(europe);

  phase(expected: string, ...lines: string[]): void {
    const now = `${this.state.year} ${this.state.season} ${this.state.phase}`;
    expect(now).toBe(expected);
    this.state = adjudicate(europe, this.state, orders(this.state, ...lines)).nextState;
  }

  /** The Units of each Nation as sorted text such as "france: A bur, F mao". */
  positions(): string[] {
    return europe.nations
      .map((n) => {
        const units = this.state.units
          .filter((u) => u.nation === n.id)
          .map(
            (u) => `${u.type === 'army' ? 'A' : 'F'} ${u.province}${u.coast ? `/${u.coast}` : ''}`,
          )
          .sort();
        return `${n.id}: ${units.join(', ')}`;
      })
      .filter((line) => !line.endsWith(': '));
  }

  supplyCenters(nation: string): string[] {
    return Object.entries(this.state.supplyCenters)
      .filter(([, owner]) => owner === nation)
      .map(([province]) => province)
      .sort();
  }
}

describe('A scripted Game on the Europe Map', () => {
  it('plays three years from the starting position and checks the board each Winter', () => {
    const game = new ScriptedGame();

    // 1901. Austria and Russia bounce in Galicia; Russia and Turkey bounce in the Black Sea.
    game.phase(
      '1901 spring orders',
      'F lon - nth',
      'F edi - nwg',
      'A lvp - yor',
      'A par - bur',
      'A mar - spa',
      'F bre - mao',
      'F kie - den',
      'A ber - kie',
      'A mun - ruh',
      'A ven - pie',
      'A rom - ven',
      'F nap - ion',
      'A vie - gal',
      'A bud - ser',
      'F tri - alb',
      'F stp/sc - bot',
      'F sev - bla',
      'A mos - ukr',
      'A war - gal',
      'F ank - bla',
      'A con - bul',
      'A smy - con',
    );
    expect(game.positions()).toEqual([
      'england: A yor, F nth, F nwg',
      'france: A bur, A spa, F mao',
      'germany: A kie, A ruh, F den',
      'italy: A pie, A ven, F ion',
      'austria: A ser, A vie, F alb',
      'russia: A ukr, A war, F bot, F sev',
      'turkey: A bul, A con, F ank',
    ]);

    game.phase(
      '1901 autumn orders',
      'F nth C A yor - nwy',
      'A yor - nwy',
      'F mao - por',
      'A bur - bel',
      'A kie - hol',
      'A ruh - bel',
      'A ven - tri',
      'A pie - mar',
      'F ion - tun',
      'F alb - gre',
      'A vie - tri',
      'F bot - swe',
      'A ukr - rum',
    );
    expect(game.state).toMatchObject({ year: 1901, season: 'winter', phase: 'adjustments' });
    expect(game.supplyCenters('england')).toEqual(['edi', 'lon', 'lvp', 'nwy']);
    expect(game.supplyCenters('france')).toEqual(['bre', 'par', 'por', 'spa']);
    expect(game.supplyCenters('germany')).toEqual(['ber', 'den', 'hol', 'kie', 'mun']);
    expect(game.supplyCenters('italy')).toEqual(['mar', 'nap', 'rom', 'tun', 'ven']);
    expect(game.supplyCenters('austria')).toEqual(['bud', 'gre', 'ser', 'tri', 'vie']);
    expect(game.supplyCenters('russia')).toEqual(['mos', 'rum', 'sev', 'stp', 'swe', 'war']);
    expect(game.supplyCenters('turkey')).toEqual(['ank', 'bul', 'con', 'smy']);

    // Winter 1901: every Nation with a spare center builds on an empty home.
    game.phase(
      '1901 winter adjustments',
      'england: build F lon',
      'france: build A par',
      'germany: build A ber',
      'germany: build A mun',
      'italy: build A rom',
      'italy: build F nap',
      'austria: build A bud',
      'austria: build F tri',
      'russia: build A mos',
      'russia: build F stp/sc',
      'turkey: build A smy',
    );
    expect(game.positions()).toEqual([
      'england: A nwy, F lon, F nth, F nwg',
      'france: A bur, A par, A spa, F por',
      'germany: A ber, A hol, A mun, A ruh, F den',
      'italy: A mar, A rom, A ven, F nap, F tun',
      'austria: A bud, A ser, A vie, F gre, F tri',
      'russia: A mos, A rum, A war, F sev, F stp/sc, F swe',
      'turkey: A bul, A con, A smy, F ank',
    ]);
    expect(game.state).toMatchObject({ year: 1902, season: 'spring', phase: 'orders' });

    // 1902. France drives Italy out of Marseilles with Support; Germany walks into Belgium.
    game.phase('1902 spring orders', 'A bur - mar', 'A spa S A bur - mar', 'A ruh - bel');
    expect(game.state).toMatchObject({ year: 1902, season: 'spring', phase: 'retreats' });
    expect(game.state.dislodged).toEqual([
      { unit: { nation: 'italy', type: 'army', province: 'mar' }, from: 'bur' },
    ]);
    game.phase('1902 spring retreats', 'A mar R pie');
    game.phase('1902 autumn orders');
    expect(game.state).toMatchObject({ year: 1902, season: 'winter', phase: 'adjustments' });
    expect(game.supplyCenters('france')).toEqual(['bre', 'mar', 'par', 'por', 'spa']);
    expect(game.supplyCenters('germany')).toEqual(['bel', 'ber', 'den', 'hol', 'kie', 'mun']);
    expect(game.supplyCenters('italy')).toEqual(['nap', 'rom', 'tun', 'ven']);

    // Winter 1902: France and Germany build; Italy has one Unit too many and gives no choice,
    // so the Fleet in Tunis, farthest from home, is disbanded.
    game.phase('1902 winter adjustments', 'france: build F bre', 'germany: build F kie');
    expect(game.positions()).toEqual([
      'england: A nwy, F lon, F nth, F nwg',
      'france: A mar, A par, A spa, F bre, F por',
      'germany: A bel, A ber, A hol, A mun, F den, F kie',
      'italy: A pie, A rom, A ven, F nap',
      'austria: A bud, A ser, A vie, F gre, F tri',
      'russia: A mos, A rum, A war, F sev, F stp/sc, F swe',
      'turkey: A bul, A con, A smy, F ank',
    ]);

    // 1903. Italy's attack on Marseilles bounces off a supported Hold; no Nation has a build or
    // a disband, so Winter is skipped altogether.
    game.phase('1903 spring orders', 'A pie - mar', 'A spa S A mar');
    game.phase('1903 autumn orders');
    expect(game.state).toMatchObject({ year: 1904, season: 'spring', phase: 'orders' });
    expect(game.positions()).toEqual([
      'england: A nwy, F lon, F nth, F nwg',
      'france: A mar, A par, A spa, F bre, F por',
      'germany: A bel, A ber, A hol, A mun, F den, F kie',
      'italy: A pie, A rom, A ven, F nap',
      'austria: A bud, A ser, A vie, F gre, F tri',
      'russia: A mos, A rum, A war, F sev, F stp/sc, F swe',
      'turkey: A bul, A con, A smy, F ank',
    ]);
    expect(game.state.finished).toBe(false);
    expect(game.state.eliminated).toEqual([]);
  });
});
