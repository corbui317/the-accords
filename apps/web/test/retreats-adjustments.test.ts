import { beforeEach, describe, expect, it } from 'vitest';
import type { GameState, Order } from '@accords/engine';
import { admin, inviteCode, newPlayer } from './support';
import { localSupabase } from '../e2e/support/local-supabase';

// Retreat and Winter adjustment Phases. A started Game (Ada England, Bo France) is moved into
// the position under test by rewriting its current Phase, then Orders go through the real
// save-orders function, so the server's rejections are what Players would meet.

const ref = (type: 'army' | 'fleet', province: string, coast?: string) =>
  coast ? { type, province, coast } : { type, province };
const retreat = (nation: string, from: string, to: string): Order => ({
  kind: 'retreat',
  nation,
  unit: ref('army', from),
  to,
});
const disband = (nation: string, type: 'army' | 'fleet', province: string): Order => ({
  kind: 'disband',
  nation,
  unit: ref(type, province),
});
const build = (nation: string, type: 'army' | 'fleet', province: string): Order => ({
  kind: 'build',
  nation,
  unit: ref(type, province),
});

async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const gameId = await ada.service.createGame('Retreats', { nation_assignment: 'pick' });
  const code = await inviteCode(ada, gameId);
  await bo.service.joinGame(code);
  await ada.service.claimNation(gameId, 'england');
  await bo.service.claimNation(gameId, 'france');
  const phaseId = await ada.service.startGame(gameId);
  const opening = (await ada.service.listPhases(gameId))[0]?.state_before as GameState;
  return { ada, bo, gameId, phaseId, opening };
}
type T = Awaited<ReturnType<typeof startedGame>>;

async function currentPhase(t: T) {
  const game = await t.ada.service.getGame(t.gameId);
  const phase = (await t.ada.service.listPhases(t.gameId)).find(
    (p) => p.id === game?.current_phase_id,
  );
  if (!phase) throw new Error('No current Phase');
  return phase;
}

// Puts the Game's current Phase into another position.
async function setPosition(
  t: T,
  kind: 'orders' | 'retreats' | 'adjustments',
  state: Partial<GameState>,
) {
  const season = kind === 'adjustments' ? 'winter' : 'autumn';
  const { error } = await admin()
    .from('phases')
    .update({
      kind,
      season,
      state_before: { ...t.opening, ...state, phase: kind, season },
    })
    .eq('id', t.phaseId);
  if (error) throw error;
}

const without = (t: T, nation: string, ...provinces: string[]) =>
  t.opening.units.filter((u) => !(u.nation === nation && provinces.includes(u.province)));

describe('retreat Phase', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
    // France's Army took Liverpool from Wales and England's Army there must retreat.
    await setPosition(t, 'retreats', {
      units: [...without(t, 'england', 'lvp'), { nation: 'france', type: 'army', province: 'lvp' }],
      dislodged: [{ unit: { nation: 'england', type: 'army', province: 'lvp' }, from: 'wal' }],
    });
  });

  it('accepts a legal retreat and a disband', async () => {
    expect(await t.ada.service.saveOrders(t.phaseId, [retreat('england', 'lvp', 'yor')])).toEqual([
      retreat('england', 'lvp', 'yor'),
    ]);
    const orders = [disband('england', 'army', 'lvp')];
    expect(await t.ada.service.saveOrders(t.phaseId, orders)).toEqual(orders);
  });

  it('rejects illegal retreats', async () => {
    const bad: [string, Order[]][] = [
      ['back to where the attacker came from', [retreat('england', 'lvp', 'wal')]],
      ['into an occupied Province', [retreat('england', 'lvp', 'edi')]],
      ['to a Province that is not adjacent', [retreat('england', 'lvp', 'par')]],
      ['into the sea by Army', [retreat('england', 'lvp', 'iri')]],
      ['for a Unit that was not dislodged', [disband('england', 'fleet', 'lon')]],
      [
        'a Move in a retreat Phase',
        [{ kind: 'move', nation: 'england', unit: ref('army', 'lvp'), to: 'yor' }],
      ],
      [
        'a Hold in a retreat Phase',
        [{ kind: 'hold', nation: 'england', unit: ref('army', 'lvp') }],
      ],
      [
        'two Orders for the dislodged Unit',
        [retreat('england', 'lvp', 'yor'), disband('england', 'army', 'lvp')],
      ],
    ];
    for (const [label, orders] of bad) {
      await expect(t.ada.service.saveOrders(t.phaseId, orders), label).rejects.toThrow(
        /legal Order|Two Orders/,
      );
    }
    expect(await t.ada.service.listOrders(t.phaseId)).toEqual([]);
  });

  it('rejects a retreat standing in for a Nation with no dislodged Unit', async () => {
    await expect(
      t.bo.service.saveOrders(t.phaseId, [retreat('france', 'lvp', 'yor')]),
    ).rejects.toThrow(/legal Order/);
  });

  it('moves the retreating Unit when the Phase resolves', async () => {
    await t.ada.service.saveOrders(t.phaseId, [retreat('england', 'lvp', 'yor')], true);
    // France has nothing to retreat, so England's submission is all the Phase waits for.
    await resolvePhase(t.phaseId);
    const next = (await currentPhase(t)).state_before as GameState;
    expect(next.units).toContainEqual({ nation: 'england', type: 'army', province: 'yor' });
  });
});

describe('Winter adjustment Phase', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('follows an Autumn that won a Supply Center, with a Winter Phase to build in', async () => {
    await setPosition(t, 'orders', {
      units: [
        ...without(t, 'england', 'lvp'),
        { nation: 'england', type: 'fleet', province: 'nth' },
      ],
    });
    const move: Order = { kind: 'move', nation: 'england', unit: ref('fleet', 'nth'), to: 'nwy' };
    await t.ada.service.saveOrders(t.phaseId, [move], true);
    await t.bo.service.saveOrders(t.phaseId, [], true);
    await resolvePhase(t.phaseId);
    const winter = await currentPhase(t);
    expect(winter).toMatchObject({ year: 1901, season: 'winter', kind: 'adjustments' });
    expect(
      await t.ada.service.saveOrders(winter?.id as string, [build('england', 'army', 'lvp')]),
    ).toHaveLength(1);
  });

  it('accepts a build on a free home Supply Center, as Army or Fleet', async () => {
    // England owns one more Supply Center than it has Units, and Liverpool is empty.
    await setPosition(t, 'adjustments', {
      units: without(t, 'england', 'lvp'),
      supplyCenters: { ...t.opening.supplyCenters, nwy: 'england' },
    });
    for (const unit of ['army', 'fleet'] as const) {
      const orders = [build('england', unit, 'lvp')];
      expect(await t.ada.service.saveOrders(t.phaseId, orders), unit).toEqual(orders);
    }
  });

  it('rejects illegal builds', async () => {
    await setPosition(t, 'adjustments', {
      units: without(t, 'england', 'lvp'),
      supplyCenters: { ...t.opening.supplyCenters, nwy: 'england' },
    });
    const bad: [string, Order[]][] = [
      ['on an occupied home Supply Center', [build('england', 'army', 'lon')]],
      ['on a Supply Center that is not a home Supply Center', [build('england', 'army', 'nwy')]],
      ['on a home Supply Center of another Nation', [build('england', 'army', 'par')]],
      ['a Fleet in an inland Province', [build('england', 'fleet', 'yor')]],
      ['a build for someone else', [build('france', 'army', 'lvp')]],
      ['a Hold in Winter', [{ kind: 'hold', nation: 'england', unit: ref('fleet', 'lon') }]],
      ['a disband when no Unit has to go', [disband('england', 'fleet', 'lon')]],
    ];
    for (const [label, orders] of bad) {
      await expect(t.ada.service.saveOrders(t.phaseId, orders), label).rejects.toThrow(
        /legal Order/,
      );
    }
    expect(await t.ada.service.listOrders(t.phaseId)).toEqual([]);
  });

  it('rejects more builds than the Nation has Supply Centers to spare', async () => {
    // Three Supply Centers, two Units away from home: one build, three free home Supply Centers.
    await setPosition(t, 'adjustments', {
      units: [
        ...t.opening.units.filter((u) => u.nation !== 'england'),
        { nation: 'england', type: 'fleet', province: 'nth' },
        { nation: 'england', type: 'army', province: 'yor' },
      ],
    });
    await expect(
      t.ada.service.saveOrders(t.phaseId, [
        build('england', 'army', 'lon'),
        build('england', 'army', 'edi'),
      ]),
    ).rejects.toThrow(/only build 1|too many/i);
    expect(
      await t.ada.service.saveOrders(t.phaseId, [build('england', 'army', 'lon')]),
    ).toHaveLength(1);
  });

  it('accepts a chosen disband and rejects disbanding more Units than needed', async () => {
    // France has four Units and three Supply Centers: it must disband one.
    await setPosition(t, 'adjustments', {
      units: [...t.opening.units, { nation: 'france', type: 'army', province: 'bur' }],
    });
    const one = [disband('france', 'army', 'bur')];
    expect(await t.bo.service.saveOrders(t.phaseId, one)).toEqual(one);
    await expect(
      t.bo.service.saveOrders(t.phaseId, [
        disband('france', 'army', 'bur'),
        disband('france', 'army', 'par'),
      ]),
    ).rejects.toThrow(/only disband 1|too many/i);
    await expect(
      t.bo.service.saveOrders(t.phaseId, [build('france', 'army', 'par')]),
    ).rejects.toThrow(/legal Order/);
  });

  it('applies a build and a disband when the Phase resolves', async () => {
    await setPosition(t, 'adjustments', {
      units: [...without(t, 'england', 'lvp'), { nation: 'france', type: 'army', province: 'bur' }],
      supplyCenters: { ...t.opening.supplyCenters, nwy: 'england' },
    });
    await t.ada.service.saveOrders(t.phaseId, [build('england', 'fleet', 'lvp')], true);
    await t.bo.service.saveOrders(t.phaseId, [disband('france', 'army', 'bur')], true);
    await resolvePhase(t.phaseId);
    const next = (await currentPhase(t)).state_before as GameState;
    expect(next.units).toContainEqual({ nation: 'england', type: 'fleet', province: 'lvp' });
    expect(next.units.some((u) => u.nation === 'france' && u.province === 'bur')).toBe(false);
  });
});

// Submitting wakes the resolver, so the Phase may already be resolved; poke it too and wait.
async function resolvePhase(phaseId: string) {
  const { url, serviceRoleKey } = localSupabase();
  await fetch(`${url}/functions/v1/resolve-phases`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ phase_id: phaseId }),
  });
  for (let i = 0; i < 60; i++) {
    const { data } = await admin().from('phases').select('resolved_at').eq('id', phaseId).single();
    if (data?.resolved_at) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('The Phase was not resolved');
}
