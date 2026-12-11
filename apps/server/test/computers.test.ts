import { describe, expect, it } from 'vitest';
import type { GameState } from '@accords/engine';
import { gameSeed, visibleState } from '../src/computers.ts';

const board: GameState = {
  year: 1901,
  season: 'spring',
  phase: 'orders',
  units: [{ nation: 'france', type: 'army', province: 'par' }],
  supplyCenters: { par: 'france' },
  dislodged: [],
  standoffs: [],
  eliminated: [],
  civilDisorder: ['england'],
  finished: false,
};

describe('what a Computer is shown', () => {
  it('is the board any Player sees, with Civil Disorder from the Seats', () => {
    expect(visibleState(board, ['turkey'])).toEqual({ ...board, civilDisorder: ['turkey'] });
  });

  it('never carries Orders, Channels or anything else beyond the board', () => {
    const polluted = {
      ...board,
      orders: [{ kind: 'hold', nation: 'germany' }],
      messages: ['france to england: let us ally'],
      channels: ['secret'],
    } as GameState;
    const seen = visibleState(polluted, []);
    expect(Object.keys(seen).sort()).toEqual(Object.keys(board).sort());
    expect(JSON.stringify(seen)).not.toMatch(/ally|secret|germany/);
  });

  it('uses one seed per Game, the same every time', () => {
    const a = '0b1c1a52-6a43-4e5e-9a35-2a7f3f1d0e11';
    expect(gameSeed(a)).toBe(gameSeed(a));
    expect(gameSeed(a)).not.toBe(gameSeed('7c2d5f6e-1111-4222-8333-444455556666'));
  });
});
