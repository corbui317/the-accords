import { describe, expect, it } from 'vitest';
import { parseOrder } from '@accords/engine';
import type { Results } from '@accords/engine';
import { inviteCode, newPlayer, passDeadline, resolveNow } from './support';
import { resultHighlights, resultMarks, sortPhases } from '../src/history';

const england = (text: string) => parseOrder(text, 'england');
const france = (text: string) => parseOrder(text, 'france');

describe('who can read the Orders of a resolved Phase', () => {
  it('every member reads every Seat’s Orders after resolution, an outsider reads none', async () => {
    const ada = await newPlayer('Ada');
    const bo = await newPlayer('Bo');
    const outsider = await newPlayer('Out');
    const gameId = await ada.service.createGame('History', { nation_assignment: 'pick' });
    await bo.service.joinGame(await inviteCode(ada, gameId));
    await ada.service.claimNation(gameId, 'england');
    await bo.service.claimNation(gameId, 'france');
    const phaseId = await ada.service.startGame(gameId);
    await ada.service.saveOrders(phaseId, [england('A lvp - yor')]);
    await bo.service.saveOrders(phaseId, [france('A par - bur')]);

    // While the Phase is open each Seat sees only its own.
    expect(await ada.service.listOrders(phaseId)).toHaveLength(1);
    expect(await bo.service.listOrders(phaseId)).toHaveLength(1);

    await passDeadline(phaseId);
    await resolveNow(phaseId);

    for (const p of [ada, bo]) {
      const seen = await p.service.listOrders(phaseId);
      expect(seen.flatMap((o) => o.orders.map((x) => x.kind + x.nation)).sort()).toEqual([
        'moveengland',
        'movefrance',
      ]);
    }
    expect(await outsider.service.listOrders(phaseId)).toEqual([]);
    const phases = await outsider.service.listPhases(gameId);
    expect(phases).toEqual([]);
  });
});

describe('putting a Phase’s results on the Map', () => {
  const results: Results = {
    orders: [
      { order: england('A lvp - yor'), outcome: 'succeeded' },
      { order: england('F lon - nth'), outcome: 'bounced', reason: 'standoff' },
      { order: england('F edi S F lon - nth'), outcome: 'cut' },
      { order: france('A par H'), outcome: 'succeeded', implicit: true },
    ],
    dislodged: [
      { unit: { nation: 'france', type: 'army', province: 'bur' }, from: 'mun', retreats: [] },
    ],
    standoffs: ['bel'],
  };

  it('draws Moves and Supports as arrows that say whether they worked', () => {
    expect(resultMarks(results)).toEqual([
      { kind: 'move', from: 'lvp', to: 'yor', failed: false, nation: 'england' },
      { kind: 'move', from: 'lon', to: 'nth', failed: true, nation: 'england' },
      { kind: 'support', from: 'edi', to: 'nth', failed: true, nation: 'england' },
    ]);
  });

  it('marks dislodged Units and standoffs', () => {
    expect(resultHighlights(results)).toEqual({ bur: 'dislodged', bel: 'standoff' });
  });

  it('puts Phases in play order whatever their Deadlines were', () => {
    const p = (year: number, season: string, kind: string) => ({ year, season, kind });
    const shuffled = [
      p(1901, 'winter', 'adjustments'),
      p(1902, 'spring', 'orders'),
      p(1901, 'autumn', 'retreats'),
      p(1901, 'spring', 'orders'),
      p(1901, 'autumn', 'orders'),
    ];
    expect(sortPhases(shuffled).map((x) => `${x.year} ${x.season} ${x.kind}`)).toEqual([
      '1901 spring orders',
      '1901 autumn orders',
      '1901 autumn retreats',
      '1901 winter adjustments',
      '1902 spring orders',
    ]);
  });

  it('keeps the final row of a finished Game after the Phase that ended it (review)', () => {
    // Same year, season and kind: the Phase that ended the Game, then the final position row.
    const row = (id: string, created_at: string) => ({
      id,
      year: 1905,
      season: 'autumn',
      kind: 'orders',
      created_at,
    });
    const ended = row('ended', '2026-01-01T10:00:00+00:00');
    const final = row('final', '2026-01-02T10:00:00+00:00');
    expect(sortPhases([final, ended]).map((x) => x.id)).toEqual(['ended', 'final']);
    expect(sortPhases([ended, final]).map((x) => x.id)).toEqual(['ended', 'final']);
  });
});
