import { beforeEach, describe, expect, it } from 'vitest';
import { adjudicate, parseOrder } from '@accords/engine';
import { europe } from '@accords/maps';
import type { GameState } from '@accords/engine';
import { admin, inviteCode, newPlayer, passDeadline, resolveNow, waitFor } from './support';
import { localSupabase } from '../e2e/support/local-supabase';

const england = (text: string) => parseOrder(text, 'england');
const france = (text: string) => parseOrder(text, 'france');

// A started Game: Ada is England, Bo is France, Cy is Germany; the other Nations are in Civil
// Disorder. Spring 1901, Orders Phase.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const cy = await newPlayer('Cy');
  const gameId = await ada.service.createGame('Resolution', {
    nation_assignment: 'pick',
    orders_minutes: 60,
    retreats_minutes: 30,
    adjustments_minutes: 45,
  });
  const code = await inviteCode(ada, gameId);
  await bo.service.joinGame(code);
  await cy.service.joinGame(code);
  await ada.service.claimNation(gameId, 'england');
  await bo.service.claimNation(gameId, 'france');
  await cy.service.claimNation(gameId, 'germany');
  const phaseId = await ada.service.startGame(gameId);
  const seats = await ada.service.listSeats(gameId);
  const seatOf = (nation: string) => seats.find((s) => s.nation === nation)?.id as string;
  return { ada, bo, cy, gameId, phaseId, seatOf };
}

type T = Awaited<ReturnType<typeof startedGame>>;
const state = async (t: T, id: string) =>
  (await t.ada.service.listPhases(t.gameId)).find((p) => p.id === id);

describe('resolving a Phase at its Deadline', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('does nothing before the Deadline, then resolves it with the saved Orders', async () => {
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor'), england('F lon - nth')]);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: false, reason: 'not ready' }]);

    await passDeadline(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: true }]);

    const phases = await t.ada.service.listPhases(t.gameId);
    expect(phases).toHaveLength(2);
    const [done, next] = phases;
    expect(done?.resolved_at).not.toBeNull();
    expect(done?.results).toBeTruthy();
    expect(next).toMatchObject({ year: 1901, season: 'autumn', kind: 'orders', resolved_at: null });
    const units = (next?.state_before as GameState).units;
    expect(units).toContainEqual({ nation: 'england', type: 'army', province: 'yor' });
    expect(units).toContainEqual({ nation: 'england', type: 'fleet', province: 'nth' });
    expect(units).toContainEqual({ nation: 'england', type: 'fleet', province: 'edi' });

    const game = await t.ada.service.getGame(t.gameId);
    expect(game?.current_phase_id).toBe(next?.id);
    // The next Deadline comes from the Game Settings (60 minutes for an Orders Phase).
    const minutes = (new Date(next?.deadline ?? 0).getTime() - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(58);
    expect(minutes).toBeLessThan(61);
  });

  it('gives a Seat that sent no Orders implicit Holds and counts the miss', async () => {
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')]);
    await passDeadline(t.phaseId);
    await resolveNow(t.phaseId);

    const [done, next] = await t.ada.service.listPhases(t.gameId);
    const results = done?.results as {
      orders: { order: { kind: string; nation: string }; outcome: string; implicit?: boolean }[];
    };
    const frenchHolds = results.orders.filter(
      (o) => o.order.nation === 'france' && o.order.kind === 'hold' && o.implicit,
    );
    expect(frenchHolds).toHaveLength(3);
    const frenchUnits = (next?.state_before as GameState).units.filter(
      (u) => u.nation === 'france',
    );
    expect(frenchUnits.map((u) => u.province).sort()).toEqual(['bre', 'mar', 'par']);

    const missed = Object.fromEntries(
      (await t.ada.service.listSeats(t.gameId)).map((s) => [s.nation, s.missed_count]),
    );
    // England had Orders (saved, not submitted); France and Germany sent none; the Seats in
    // Civil Disorder are never counted.
    expect(missed).toMatchObject({ england: 0, france: 1, germany: 1, turkey: 0 });
  });

  it('resets the missed count when a Player takes part again', async () => {
    await passDeadline(t.phaseId);
    await resolveNow(t.phaseId);
    const next = (await t.bo.service.getGame(t.gameId))?.current_phase_id as string;
    await t.bo.service.saveOrders(next, [france('A par - bur')], true);
    await passDeadline(next);
    await resolveNow(next);
    const seats = await t.bo.service.listSeats(t.gameId);
    expect(seats.find((s) => s.nation === 'france')?.missed_count).toBe(0);
    expect(seats.find((s) => s.nation === 'germany')?.missed_count).toBe(2);
  });

  it('shows everyone every Seat’s Orders once the Phase has resolved', async () => {
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')]);
    expect(await t.bo.service.listOrders(t.phaseId)).toEqual([]);
    await passDeadline(t.phaseId);
    await resolveNow(t.phaseId);
    const seen = await t.bo.service.listOrders(t.phaseId);
    expect(seen.map((o) => o.seat_id)).toContain(t.seatOf('england'));
  });

  it('does not resolve a paused Game, and resolves it once play resumes', async () => {
    await admin().from('games').update({ paused: true }).eq('id', t.gameId);
    await passDeadline(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: false, reason: 'Game paused' }]);
    expect((await state(t, t.phaseId))?.resolved_at).toBeNull();
    // The unscoped sweep (what the scheduled job does) must skip it too. It also sweeps Games of
    // other test files running in parallel, so look at this Game's Phase, not at all outcomes.
    await resolveNow();
    expect((await state(t, t.phaseId))?.resolved_at).toBeNull();

    await admin().from('games').update({ paused: false }).eq('id', t.gameId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: true }]);
  });

  it('resolves once when triggered twice at the same moment', async () => {
    await passDeadline(t.phaseId);
    const outcomes = (await Promise.all([resolveNow(t.phaseId), resolveNow(t.phaseId)])).flat();
    expect(outcomes.filter((o) => o.resolved)).toHaveLength(1);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: false }]);
    expect(await t.ada.service.listPhases(t.gameId)).toHaveLength(2);
  });

  it('rejects callers that are not the server', async () => {
    const { url, anonKey } = localSupabase();
    const asPlayer = await t.ada.client.auth.getSession();
    for (const key of [anonKey, asPlayer.data.session?.access_token ?? '']) {
      const res = await fetch(`${url}/functions/v1/resolve-phases`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ phase_id: t.phaseId }),
      });
      expect(res.status).toBe(401);
    }
    await expect(
      t.ada.client.rpc('resolve_phase', {
        p_phase: t.phaseId,
        p_results: {},
        p_next_state: {},
        p_played: [],
        p_missed: [],
      }),
    ).resolves.toMatchObject({ error: expect.anything() });
    expect((await state(t, t.phaseId))?.resolved_at).toBeNull();
  });
});

describe('resolving early', () => {
  it('resolves by itself as soon as every Seat with Orders to give has submitted', async () => {
    const t = await startedGame();
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')], true);
    await t.bo.service.setSubmitted(t.phaseId, true);
    // Cy has not submitted yet: still open.
    await new Promise((r) => setTimeout(r, 1500));
    expect((await state(t, t.phaseId))?.resolved_at).toBeNull();

    await t.cy.service.setSubmitted(t.phaseId, true);
    const next = await waitFor('the Phase to resolve', async () => {
      const g = await t.ada.service.getGame(t.gameId);
      return g?.current_phase_id !== t.phaseId && g?.current_phase_id;
    });
    expect(next).not.toBe(t.phaseId);
    expect((await state(t, t.phaseId))?.resolved_at).not.toBeNull();
    // Everyone took part, so nobody missed.
    const seats = await t.ada.service.listSeats(t.gameId);
    expect(seats.every((s) => s.missed_count === 0)).toBe(true);
  });

  it('is not held up by a Seat that withdrew its submission', async () => {
    const t = await startedGame();
    // Never everyone at once: the moment the last Seat submits, the server may resolve the Phase.
    await t.ada.service.setSubmitted(t.phaseId, true);
    await t.cy.service.setSubmitted(t.phaseId, true);
    await t.cy.service.setSubmitted(t.phaseId, false);
    await t.bo.service.setSubmitted(t.phaseId, true);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: false, reason: 'not ready' }]);
  });
});

describe('the scheduled job', () => {
  it('is set up to run every minute', async () => {
    const { data, error } = await admin().rpc('scheduler_status');
    expect(error).toBeNull();
    expect(data).toEqual([expect.objectContaining({ schedule: '* * * * *', active: true })]);
  });

  it('resolves every Phase past its Deadline when it runs', async () => {
    const a = await startedGame();
    const b = await startedGame();
    const open = await startedGame();
    await passDeadline(a.phaseId);
    await passDeadline(b.phaseId);
    // What the job runs every minute:
    const { error } = await admin().rpc('poke_resolver');
    expect(error).toBeNull();
    await waitFor('both late Phases to resolve', async () => {
      const done = await Promise.all([a, b].map((g) => state(g, g.phaseId)));
      return done.every((p) => p?.resolved_at) && true;
    });
    expect((await state(open, open.phaseId))?.resolved_at).toBeNull();
  });
});

describe('after the Phase', () => {
  it('ends the Game with the final position when a Nation wins outright', async () => {
    const t = await startedGame();
    const phase = await state(t, t.phaseId);
    const start = phase?.state_before as GameState;
    const centers = Object.keys(start.supplyCenters);
    const nearlyWon: GameState = {
      ...start,
      season: 'autumn',
      units: start.units.filter((u) => u.nation === 'england'),
      supplyCenters: Object.fromEntries(
        centers.map((c, i) => [c, i < 18 ? 'england' : (start.supplyCenters[c] as string)]),
      ),
    };
    await admin()
      .from('phases')
      .update({ state_before: nearlyWon, season: 'autumn' })
      .eq('id', t.phaseId);
    await passDeadline(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: true }]);

    const game = await t.ada.service.getGame(t.gameId);
    expect(game?.status).toBe('finished');
    const last = (await t.ada.service.listPhases(t.gameId)).find(
      (p) => p.id === game?.current_phase_id,
    );
    expect(last?.resolved_at).not.toBeNull();
    expect((last?.state_before as GameState).winner).toBe('england');
    // Nothing more to resolve.
    expect(await resolveNow(game?.current_phase_id ?? '')).toMatchObject([{ resolved: false }]);
  });
});

describe('a Phase nobody with a Player has anything to order in', () => {
  it('is offered to the resolver and resolves at once, without waiting for the Deadline (review)', async () => {
    const t = await startedGame();
    // Winter: only Russia (Civil Disorder) owes a build; England, France and Germany are level.
    const open = (await state(t, t.phaseId))!.state_before as GameState;
    const { error } = await admin()
      .from('phases')
      .update({
        kind: 'adjustments',
        season: 'winter',
        state_before: {
          ...open,
          phase: 'adjustments',
          season: 'winter',
          units: open.units.filter((u) => !(u.nation === 'russia' && u.province === 'war')),
        },
      })
      .eq('id', t.phaseId);
    if (error) throw error;

    const { data: candidates } = await admin().rpc('candidate_phases');
    expect(candidates).toContain(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: true }]);
    const game = await t.ada.service.getGame(t.gameId);
    expect(game?.current_phase_id).not.toBe(t.phaseId);
  });
});

describe('storing a result decided on stale information (review)', () => {
  // What the Edge Function does: read, adjudicate, then commit with what it read.
  async function decided(t: T) {
    const { data: phase } = await admin().from('phases').select().eq('id', t.phaseId).single();
    const { data: orders } = await admin().from('orders').select().eq('phase_id', t.phaseId);
    const { results, nextState } = adjudicate(europe, phase.state_before, []);
    const stamps = (orders ?? []).map((o) => o.updated_at as string).sort();
    return {
      p_phase: t.phaseId,
      p_results: results,
      p_next_state: nextState,
      p_played: [],
      p_missed: [],
      p_deadline: phase.deadline as string,
      p_orders_count: stamps.length,
      p_orders_seen: stamps.length ? stamps[stamps.length - 1] : null,
    };
  }
  const commit = async (args: object) => {
    const { data, error } = await admin().rpc('resolve_phase', args);
    if (error) throw error;
    return data as string | null;
  };

  it('commits when nothing changed since it was read', async () => {
    const t = await startedGame();
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')]);
    expect(await commit(await decided(t))).not.toBeNull();
  });

  it('refuses when the Deadline was extended in the meantime', async () => {
    const t = await startedGame();
    const args = await decided(t);
    await t.ada.service.extendDeadline(t.gameId, 30);
    expect(await commit(args)).toBeNull();
    expect((await state(t, t.phaseId))?.resolved_at).toBeNull();
  });

  it('refuses when an Order was saved or changed in the meantime', async () => {
    const t = await startedGame();
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')]);
    const args = await decided(t);
    await new Promise((r) => setTimeout(r, 20));
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - wal')]);
    expect(await commit(args)).toBeNull();

    const fresh = await decided(t);
    await t.bo.service.saveOrders(t.phaseId, [france('A par - bur')]);
    expect(await commit(fresh)).toBeNull();
    expect((await state(t, t.phaseId))?.resolved_at).toBeNull();
  });
});
