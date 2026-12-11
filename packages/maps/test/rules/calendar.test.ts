import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import { adjudicate, legalBuilds, pendingNations, type GameState } from '@accords/engine';
import { orders, stateFrom } from '@accords/engine/testing';
import { play, playFrom } from './datc/helpers.ts';

function phaseOf(state: GameState): string {
  return `${state.year} ${state.season} ${state.phase}`;
}

describe('The calendar', () => {
  it('runs Spring orders, Autumn orders, then Winter adjustments, then the next Spring', () => {
    let state = stateFrom(europe, 'france: A par, A mar');
    const seen = [phaseOf(state)];
    // Spring: no one is dislodged. Autumn: France takes Spain, which needs a build.
    state = adjudicate(europe, state, orders(state, 'A mar - spa')).nextState;
    seen.push(phaseOf(state));
    state = adjudicate(europe, state, []).nextState;
    seen.push(phaseOf(state));
    state = adjudicate(europe, state, []).nextState;
    seen.push(phaseOf(state));
    expect(seen).toEqual([
      '1901 spring orders',
      '1901 autumn orders',
      '1901 winter adjustments',
      '1902 spring orders',
    ]);
  });

  it('adds a retreat Phase after Spring and Autumn orders only when a Unit was dislodged', () => {
    const lines = ['A ven - tri', 'A tyl S A ven - tri', 'A tri H'];
    const spring = play('austria: A tri; italy: A ven, A tyl', lines);
    expect(phaseOf(spring.nextState)).toBe('1901 spring retreats');
    const none = play('austria: A tri; italy: A ven, A tyl', ['A ven H']);
    expect(phaseOf(none.nextState)).toBe('1901 autumn orders');

    const autumn = play('austria: A tri; italy: A ven, A tyl', lines, { season: 'autumn' });
    expect(phaseOf(autumn.nextState)).toBe('1901 autumn retreats');
    const afterRetreat = playFrom(autumn.nextState, ['A tri R ser']);
    expect(phaseOf(afterRetreat.nextState)).toMatch(/winter adjustments|1902 spring orders/);
  });

  it('skips the Winter adjustments when every Nation has as many Units as Supply Centers', () => {
    const r = play('france: A par, A mar, F bre', [], {
      season: 'autumn',
      supplyCenters: 'france: par, mar, bre',
    });
    expect(phaseOf(r.nextState)).toBe('1902 spring orders');
  });

  it('skips the Winter adjustments when no Nation can build and none has to disband', () => {
    // France owns an extra center but has no empty home Supply Center to build on.
    const r = play('france: A par, A mar, F bre, A spa', [], {
      season: 'autumn',
      supplyCenters: 'france: par, mar, bre, por',
    });
    expect(r.nextState.supplyCenters['spa']).toBe('france');
    expect(phaseOf(r.nextState)).toBe('1902 spring orders');
  });

  it('keeps the Winter adjustments when a Nation can build', () => {
    const r = play('france: A par, A mar, A spa', [], {
      season: 'autumn',
      supplyCenters: 'france: par, mar, bre',
    });
    expect(phaseOf(r.nextState)).toBe('1901 winter adjustments');
  });

  it('keeps the Winter adjustments when a Nation has to disband', () => {
    const r = play('france: A par, A mar, F bre, A bur', ['A bur H'], {
      season: 'autumn',
      supplyCenters: 'france: par, mar, bre',
    });
    expect(phaseOf(r.nextState)).toBe('1901 winter adjustments');
  });

  it("moves from Winter to the next year's Spring", () => {
    const state = stateFrom(europe, 'france: A par, A mar', {
      season: 'winter',
      phase: 'adjustments',
      year: 1903,
    });
    const next = adjudicate(europe, state, orders(state, 'france: build F bre')).nextState;
    expect(phaseOf(next)).toBe('1904 spring orders');
    expect(next.units).toContainEqual({ nation: 'france', type: 'fleet', province: 'bre' });
  });
});

const GERMAN_HALF =
  'germany: ber, kie, mun, den, hol, swe, nwy, par, bre, mar, spa, por, lon, edi, lvp, vie, bud';

describe('Solo Victory', () => {
  it('is not declared at exactly half of the Supply Centers', () => {
    const r = play('germany: A sil', [], { season: 'autumn', supplyCenters: GERMAN_HALF });
    expect(r.nextState.finished).toBe(false);
    expect(r.nextState.winner).toBeUndefined();
  });

  it('is declared as soon as a Nation holds more than half after Autumn', () => {
    const r = play('germany: A tyl', ['A tyl - tri'], {
      season: 'autumn',
      supplyCenters: GERMAN_HALF,
    });
    expect(r.nextState.supplyCenters['tri']).toBe('germany');
    expect(r.nextState.finished).toBe(true);
    expect(r.nextState.winner).toBe('germany');
  });

  it('is not declared after Spring orders, whatever the units stand on', () => {
    const r = play('germany: A tyl', ['A tyl - tri'], {
      season: 'spring',
      supplyCenters: GERMAN_HALF,
    });
    expect(r.nextState.finished).toBe(false);
  });

  it('is reached by a scripted Game and then stops the Game', () => {
    let state = stateFrom(europe, 'germany: A tyl, A sil', {
      year: 1905,
      supplyCenters: GERMAN_HALF,
    });
    state = adjudicate(europe, state, orders(state, 'A tyl - tri')).nextState;
    expect(state.finished).toBe(false);
    expect(phaseOf(state)).toBe('1905 autumn orders');
    state = adjudicate(europe, state, orders(state, 'A sil H')).nextState;
    expect(state).toMatchObject({ finished: true, winner: 'germany' });
    expect(() => adjudicate(europe, state, [])).toThrow(/finished/);
    expect(pendingNations(europe, state)).toEqual([]);
  });

  it('survives a round trip through JSON', () => {
    const r = play('germany: A tyl', ['A tyl - tri'], {
      season: 'autumn',
      supplyCenters: GERMAN_HALF,
    });
    expect(JSON.parse(JSON.stringify(r.nextState))).toEqual(r.nextState);
  });
});

describe('Eliminated Nations', () => {
  const setup = 'russia: A arm, F bla; turkey: A ank';
  const lines = ['A arm - ank', 'F bla S A arm - ank', 'A ank H'];

  it('are removed when they have no Supply Centers and no Units', () => {
    const state = stateFrom(europe, setup, {
      season: 'autumn',
      supplyCenters: 'turkey: ank; russia: sev',
    });
    const r = playFrom(state, lines);
    expect(r.nextState.phase).toBe('retreats');
    const done = playFrom(r.nextState, []);
    expect(done.nextState.eliminated).toContain('turkey');
    expect(done.nextState.eliminated).not.toContain('russia');
    expect(done.nextState.supplyCenters['ank']).toBe('russia');
  });

  it('stay in the Game while they still have Units, even with no Supply Centers', () => {
    const state = stateFrom(europe, 'russia: A arm, F bla; turkey: A ank, F aeg', {
      season: 'autumn',
      supplyCenters: 'turkey: ank; russia: sev',
    });
    const r = playFrom(state, lines);
    const done = playFrom(r.nextState, []);
    expect(done.nextState.eliminated).not.toContain('turkey');
    expect(done.nextState.phase).toBe('adjustments');
  });

  it('stop appearing in later Phases', () => {
    const state = stateFrom(europe, setup, {
      season: 'autumn',
      supplyCenters: 'turkey: ank; russia: sev',
    });
    const next = playFrom(playFrom(state, lines).nextState, []).nextState;
    expect(next.eliminated).toContain('turkey');
    expect(pendingNations(europe, next)).not.toContain('turkey');
    expect(pendingNations(europe, next)).toContain('russia');
    expect(legalBuilds(europe, { ...next, phase: 'adjustments' }, 'turkey')).toEqual([]);
  });
});

describe('Nations with something to submit', () => {
  it('lists the Nations with Units in an orders Phase, skipping Civil Disorder and eliminated Nations', () => {
    const state = stateFrom(europe, 'france: A par; germany: A mun; italy: A ven', {
      civilDisorder: ['germany'],
    });
    expect(pendingNations(europe, state)).toEqual(['france', 'italy']);
  });

  it('lists the Nations with dislodged Units in a retreat Phase', () => {
    const state = stateFrom(europe, 'italy: A ven', {
      phase: 'retreats',
      dislodged: 'austria: A tri from ven',
    });
    expect(pendingNations(europe, state)).toEqual(['austria']);
  });

  it('lists the Nations with a build or a disband in a Winter Phase', () => {
    const state = stateFrom(europe, 'france: A par, A mar, F bre, A bur; germany: A mun', {
      season: 'winter',
      phase: 'adjustments',
      supplyCenters: 'france: par, mar, bre; germany: ber, mun, kie',
    });
    expect(pendingNations(europe, state)).toEqual(['france', 'germany']);
  });
});
