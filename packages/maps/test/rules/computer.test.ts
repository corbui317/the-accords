import { europe } from '@accords/maps';
import { describe, expect, it } from 'vitest';
import {
  adjudicate,
  checkOrders,
  computerOrders,
  formatOrder,
  initialState,
  pendingNations,
  type GameState,
  type Order,
} from '@accords/engine';
import { stateFrom } from '@accords/engine/testing';

function texts(orders: Order[]): string[] {
  return orders.map(formatOrder).sort();
}

describe('A Computer player', () => {
  it('takes an undefended adjacent neutral Supply Center', () => {
    const state = stateFrom(europe, 'france: A pic');
    expect(texts(computerOrders(europe, state, 'france', 1))).toEqual(['A pic - bel']);
  });

  it('moves a Unit into an undefended home centre that an enemy Unit could take', () => {
    const state = stateFrom(europe, 'france: A gas, A mar; germany: A bur');
    const chosen = texts(computerOrders(europe, state, 'france', 1));
    expect(chosen).toContain('A gas - par');
    expect(chosen).toContain('A mar H');
  });

  it('keeps a Unit on a home centre that an enemy Unit could attack', () => {
    const state = stateFrom(europe, 'france: A par; germany: A bur');
    expect(texts(computerOrders(europe, state, 'france', 1))).toEqual(['A par H']);
  });

  it('supports an attack on a Supply Center held by an enemy Unit', () => {
    const state = stateFrom(europe, 'austria: A ser, A gre; turkey: A bul', {
      supplyCenters: 'austria: vie, bud, tri, gre, rum, ser; turkey: bul, con, ank, smy',
    });
    const chosen = texts(computerOrders(europe, state, 'austria', 3));
    const attack = chosen.find((t) => /^A (ser|gre) - bul$/.test(t));
    expect(attack).toBeDefined();
    expect(chosen).toContain(
      attack === 'A ser - bul' ? 'A gre S A ser - bul' : 'A ser S A gre - bul',
    );
  });

  it('retreats towards home', () => {
    const state = stateFrom(europe, 'germany: A kie; england: A hol', {
      phase: 'retreats',
      dislodged: 'france: A ruh from mun',
    });
    const [order] = computerOrders(europe, state, 'france', 1);
    expect(order?.kind).toBe('retreat');
    expect(formatOrder(order as Order)).toMatch(/ R (bur|bel)$/);
  });

  it('disbands the Unit farthest from home', () => {
    const state = stateFrom(europe, 'turkey: A smy, F ank, A mos', {
      phase: 'adjustments',
      season: 'winter',
      supplyCenters: 'turkey: smy, ank',
    });
    expect(texts(computerOrders(europe, state, 'turkey', 1))).toEqual([
      'A mos disband'.replace(' disband', ' D'),
    ]);
  });

  it('builds at free home centres when it can', () => {
    const state = stateFrom(europe, 'france: A par', {
      phase: 'adjustments',
      season: 'winter',
      supplyCenters: 'france: par, mar, bre, bel, spa',
    });
    const chosen = computerOrders(europe, state, 'france', 1);
    expect(chosen).toHaveLength(2);
    expect(chosen.every((o) => o.kind === 'build')).toBe(true);
    expect(chosen.map((o) => o.unit.province).sort()).toEqual(['bre', 'mar']);
  });

  it('gives the same Orders for the same seed', () => {
    const state = initialState(europe);
    for (const nation of europe.nations) {
      const a = computerOrders(europe, state, nation.id, 42);
      expect(computerOrders(europe, state, nation.id, 42)).toEqual(a);
    }
  });

  it('accepts advice without breaking legality', () => {
    const state = initialState(europe);
    const orders = computerOrders(europe, state, 'france', 5, { targets: ['spa'] });
    expect(checkOrders(europe, state, 'france', orders).ok).toBe(true);
  });
});

/** Plays a Game of Computers; every Phase every Nation's Orders must pass the engine's intake. */
function play(seed: number, maxYears: number): { state: GameState; phases: number } {
  let state = initialState(europe);
  let phases = 0;
  while (!state.finished && state.year < 1901 + maxYears) {
    const all: Order[] = [];
    for (const nation of pendingNations(europe, state)) {
      const orders = computerOrders(europe, state, nation, seed);
      const check = checkOrders(europe, state, nation, orders);
      if (!check.ok) throw new Error(`${nation} ${state.year} ${state.season}: ${check.error}`);
      all.push(...orders);
    }
    state = adjudicate(europe, state, all).nextState;
    phases++;
  }
  return { state, phases };
}

describe('Seven Computers on the Europe Map', () => {
  it('play to a Solo Victory or the year cap with only legal Orders', () => {
    const { state, phases } = play(7, 30);
    expect(phases).toBeGreaterThan(10);
    expect(state.finished || state.year >= 1931).toBe(true);
  }, 60_000);

  it('give legal Orders in every Phase kind on games from several seeds', () => {
    const kinds = new Set<string>();
    for (const seed of [1, 2, 3]) {
      let state = initialState(europe);
      while (!state.finished && state.year < 1911) {
        kinds.add(state.phase);
        const all: Order[] = [];
        for (const nation of pendingNations(europe, state)) {
          const orders = computerOrders(europe, state, nation, seed);
          expect(checkOrders(europe, state, nation, orders).ok).toBe(true);
          all.push(...orders);
        }
        state = adjudicate(europe, state, all).nextState;
      }
    }
    expect([...kinds].sort()).toEqual(['adjustments', 'orders', 'retreats']);
  }, 60_000);
});
