import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate, formatOrder, legalBuilds, legalOrders } from '@accords/engine';
import { stateFrom } from '@accords/engine/testing';
import { playFrom } from './helpers.js';

function winter(setup: string, supplyCenters: string, civilDisorder: string[] = []) {
  return stateFrom(europe, setup, {
    season: 'winter',
    phase: 'adjustments',
    supplyCenters,
    civilDisorder,
  });
}

function adjust(
  setup: string,
  supplyCenters: string,
  lines: string[],
  civilDisorder: string[] = [],
) {
  return playFrom(winter(setup, supplyCenters, civilDisorder), lines);
}

function provinces(r: ReturnType<typeof adjust>): string[] {
  return r.nextState.units
    .map((u) => `${u.type === 'army' ? 'A' : 'F'} ${u.province}${u.coast ? `/${u.coast}` : ''}`)
    .sort();
}

describe('DATC 6.I building', () => {
  it('6.I.1 too many build orders: only as many as the Nation is entitled to are built', () => {
    const r = adjust(
      'germany: A pru, A sil, A ruh',
      'germany: ber, kie, mun, hol',
      ['build A ber', 'build A kie', 'build A mun'].map((l) => `germany: ${l}`),
    );
    expect(r.outcome('build A ber')).toBe('succeeded');
    expect(r.outcome('build A kie')).toBe('invalid');
    expect(r.outcome('build A mun')).toBe('invalid');
    expect(provinces(r)).toEqual(['A ber', 'A pru', 'A ruh', 'A sil']);
  });

  it('6.I.2 Fleets cannot be built in inland Provinces', () => {
    const r = adjust('russia: A gal, A ukr, F bla, F bot', 'russia: mos, war, sev, stp, rum', [
      'russia: build F mos',
    ]);
    expect(r.outcome('build F mos')).toBe('invalid');
    expect(r.nextState.units).toHaveLength(4);
  });

  it('6.I.3 a Supply Center must be empty for a build', () => {
    const r = adjust('germany: A ber, A sil, A pru', 'germany: ber, kie, mun, hol', [
      'germany: build A ber',
    ]);
    expect(r.outcome('build A ber')).toBe('invalid');
    expect(r.reason('build A ber')).toMatch(/occupied/);
    expect(r.nextState.units).toHaveLength(3);
  });

  it('6.I.4 both coasts must be empty for a build', () => {
    const r = adjust('russia: F stp/nc, A gal, A ukr', 'russia: mos, war, sev, stp, rum', [
      'russia: build F stp/sc',
      'russia: build A war',
    ]);
    expect(r.outcome('build F stp/sc')).toBe('invalid');
    expect(r.outcome('build A war')).toBe('succeeded');
  });

  it('6.I.5 a home Supply Center that is not owned cannot be built in', () => {
    const r = adjust('germany: A hol, A den, A sil', 'germany: kie, mun, hol, den; russia: ber', [
      'germany: build A ber',
    ]);
    expect(r.outcome('build A ber')).toBe('invalid');
    expect(r.nextState.units).toHaveLength(3);
  });

  it('6.I.6 an owned Supply Center that is not a home cannot be built in', () => {
    const r = adjust('germany: A sil, A pru, A ruh', 'germany: ber, kie, mun, hol', [
      'germany: build A hol',
    ]);
    expect(r.outcome('build A hol')).toBe('invalid');
    expect(r.reason('build A hol')).toMatch(/home/);
  });

  it('6.I.7 only one build is allowed in a home Supply Center', () => {
    const r = adjust('germany: A pru', 'germany: ber, kie, mun, hol', [
      'germany: build A ber',
      'germany: build F ber',
    ]);
    expect(r.outcome('build A ber')).toBe('succeeded');
    expect(r.outcome('build F ber')).toBe('invalid');
  });

  it('ignores a coast named for a Fleet build in a Province without coasts, as a Move does', () => {
    const r = adjust('england: A yor', 'england: lon, lvp, edi', ['england: build F lon/nc']);
    expect(r.outcome('build F lon/nc')).toBe('succeeded');
    expect(r.nextState.units.find((u) => u.province === 'lon')).toEqual({
      nation: 'england',
      type: 'fleet',
      province: 'lon',
    });
  });

  it('6.B.14 a Fleet build in a two-coast Province must name a coast', () => {
    const r = adjust('russia: A gal, A ukr, A sil, F bla', 'russia: mos, war, sev, stp, rum', [
      'russia: build F stp',
    ]);
    expect(r.outcome('build F stp')).toBe('invalid');
    expect(r.reason('build F stp')).toMatch(/coast/);
    const named = adjust('russia: A gal, A ukr, A sil, F bla', 'russia: mos, war, sev, stp, rum', [
      'russia: build F stp/sc',
    ]);
    expect(named.at('stp/sc')).toBe('F stp/sc');
  });
});

describe('Building and disbanding', () => {
  it('builds an Army and a Fleet where the Nation owns empty home Supply Centers', () => {
    const r = adjust('germany: A sil', 'germany: ber, kie, mun, hol', [
      'germany: build A ber',
      'germany: build F kie',
    ]);
    expect(provinces(r)).toEqual(['A ber', 'A sil', 'F kie']);
  });

  it('refuses a Fleet in an inland home and an Army at sea', () => {
    const r = adjust('germany: A sil', 'germany: ber, kie, mun, hol', ['germany: build F mun']);
    expect(r.outcome('build F mun')).toBe('invalid');
  });

  it('loses builds that cannot be placed', () => {
    const r = adjust('germany: A ber, A kie, A mun', 'germany: ber, kie, mun, hol, den', [
      'germany: build A ber',
    ]);
    expect(r.nextState.units).toHaveLength(3);
  });

  it('rejects a build when the Nation has as many Units as Supply Centers', () => {
    const r = adjust('germany: A sil', 'germany: ber', ['germany: build A ber']);
    expect(r.outcome('build A ber')).toBe('invalid');
  });

  it('disbands the Units a Nation chooses', () => {
    const r = adjust('france: F bre, A par, A mar, A bur', 'france: bre, par, mar', [
      'france: A bur D',
    ]);
    expect(provinces(r)).toEqual(['A mar', 'A par', 'F bre']);
    expect(r.outcome('A bur D')).toBe('succeeded');
  });

  it('rejects a disband when the Nation does not have to disband', () => {
    const r = adjust('france: F bre, A par', 'france: bre, par, mar', ['france: A par D']);
    expect(r.outcome('A par D')).toBe('invalid');
    expect(r.nextState.units).toHaveLength(2);
  });

  it("rejects an order to disband another Nation's Unit", () => {
    const r = adjust(
      'france: F bre, A par, A mar, A bur; germany: A mun',
      'france: bre, par; germany: ber, mun',
      ['germany: A bur D'],
    );
    const invalid = r.results.orders.filter((o) => o.outcome === 'invalid');
    expect(invalid.map((o) => formatOrder(o.order))).toEqual(['A bur D']);
    expect(invalid[0]?.reason).toMatch(/no such Unit/);
  });
});

describe('DATC 6.J civil disorder and disbands', () => {
  const france = 'france: F bre, A par, A mar, A bur';

  it('6.J.1 too many disband orders: only as many as needed are used', () => {
    const r = adjust(france, 'france: bre, par, mar', [
      'france: A bur D',
      'france: A par D',
      'france: A mar D',
    ]);
    expect(r.outcome('A bur D')).toBe('succeeded');
    expect(r.outcome('A par D')).toBe('invalid');
    expect(r.outcome('A mar D')).toBe('invalid');
    expect(provinces(r)).toEqual(['A mar', 'A par', 'F bre']);
  });

  it('6.J.2 removing the same Unit twice counts once, and the game disbands the rest', () => {
    const r = adjust('france: F bre, A par, A mar, A bur, A gas', 'france: bre, par, mar', [
      'france: A bur D',
      'france: A bur D',
    ]);
    expect(provinces(r)).toEqual(['A mar', 'A par', 'F bre']);
    expect(r.results.orders.filter((o) => o.implicit)).toHaveLength(1);
  });

  it('6.J.3 two Armies at different distances: the farther one goes first', () => {
    const r = adjust('austria: A vie, A ser, A gre', 'austria: vie', []);
    expect(provinces(r)).toEqual(['A vie']);
    const first = r.results.orders.filter((o) => o.implicit).map((o) => formatOrder(o.order));
    expect(first).toEqual(['A gre D', 'A ser D']);
  });

  it('6.J.4 two Armies at equal distance: alphabetical order of the Province name decides', () => {
    const r = adjust('austria: A vie, A ser, A gal', 'austria: vie, bud', []);
    expect(provinces(r)).toEqual(['A ser', 'A vie']);
  });

  it('6.J.5 two Fleets at different distances: the farther one goes first', () => {
    const r = adjust('turkey: F ank, F aeg, F ion', 'turkey: ank', []);
    expect(provinces(r)).toEqual(['F ank']);
    expect(r.results.orders.filter((o) => o.implicit).map((o) => formatOrder(o.order))).toEqual([
      'F ion D',
      'F aeg D',
    ]);
  });

  it('6.J.6 two Fleets at equal distance: alphabetical order of the Province name decides', () => {
    const r = adjust('turkey: F ank, F aeg, F eas', 'turkey: ank, con', []);
    expect(provinces(r)).toEqual(['F ank', 'F eas']);
  });

  it('6.J.7 a Fleet and an Army at equal distance: the Fleet goes first', () => {
    const r = adjust('turkey: F ank, F aeg, A bul', 'turkey: ank, con', []);
    expect(provinces(r)).toEqual(['A bul', 'F ank']);
  });

  it('6.J.8 a Fleet closer to home than an Army: the Army goes first', () => {
    const r = adjust('turkey: F ank, F aeg, A gre', 'turkey: ank, con', []);
    expect(provinces(r)).toEqual(['F aeg', 'F ank']);
  });

  it('counts the distance of a Fleet through sea and coast Provinces, and of an Army by land', () => {
    // A Fleet in the Ionian Sea is two moves from Turkey's home in Smyrna; an Army in Greece
    // is also two moves from Constantinople by land, so the Fleet goes first on the tie.
    const r = adjust('turkey: F ank, F ion, A gre', 'turkey: ank, con', []);
    expect(provinces(r)).toEqual(['A gre', 'F ank']);
  });

  it('a Nation in Civil Disorder builds nothing, even if it gave Orders', () => {
    const r = adjust(
      'germany: A sil',
      'germany: ber, kie, mun, hol',
      ['germany: build A ber'],
      ['germany'],
    );
    expect(r.outcome('build A ber')).toBe('invalid');
    expect(r.nextState.units).toHaveLength(1);
  });

  it('a Nation in Civil Disorder has its Units disbanded farthest from home first', () => {
    const r = adjust(
      'france: F bre, A par, A mar, A bur',
      'france: bre, par, mar',
      ['france: A par D'],
      ['france'],
    );
    expect(r.outcome('A par D')).toBe('invalid');
    expect(provinces(r)).toEqual(['A mar', 'A par', 'F bre']);
  });
  it('counts a Fleet on one coast as far as the paths from that coast, not the other', () => {
    // From the north coast of Spain, Marseilles is not one move away: both Units are two
    // moves from a home Supply Center, so the Fleet goes first.
    const r = adjust('france: F spa/nc, A bel', 'france: bre', [], ['france']);
    expect(provinces(r)).toEqual(['A bel']);
  });
});

describe('legalOrders in Winter', () => {
  it('lists the disbands of a Nation that must disband', () => {
    const state = winter('france: F bre, A par, A mar, A bur', 'france: bre, par, mar');
    const unit = state.units.find((u) => u.province === 'bur');
    if (!unit) throw new Error('no unit');
    expect(legalOrders(europe, state, unit).map(formatOrder)).toEqual(['A bur D']);
  });

  it('lists no disband for a Nation with enough Supply Centers', () => {
    const state = winter('france: F bre, A par', 'france: bre, par, mar');
    const unit = state.units[0];
    if (!unit) throw new Error('no unit');
    expect(legalOrders(europe, state, unit)).toEqual([]);
  });

  it('lists every build a Nation could make, one per coast of a two-coast Province', () => {
    const state = winter('russia: A gal, A ukr, A sil, F bla', 'russia: mos, war, sev, stp, rum');
    const texts = legalBuilds(europe, state, 'russia').map(formatOrder).sort();
    expect(texts).toEqual([
      'build A mos',
      'build A sev',
      'build A stp',
      'build A war',
      'build F sev',
      'build F stp/nc',
      'build F stp/sc',
    ]);
  });

  it('lists no builds for a Nation in Civil Disorder', () => {
    const state = winter('russia: A gal', 'russia: mos, war', ['russia']);
    expect(legalBuilds(europe, state, 'russia')).toEqual([]);
  });

  it('only lists Orders that adjudicate accepts', () => {
    const state = winter('russia: A gal, A ukr, A sil, F bla', 'russia: mos, war, sev, stp, rum');
    for (const order of legalBuilds(europe, state, 'russia')) {
      const { results } = adjudicate(europe, state, [order]);
      expect(results.orders.find((r) => !r.implicit)?.outcome, formatOrder(order)).not.toBe(
        'invalid',
      );
    }
  });
});
