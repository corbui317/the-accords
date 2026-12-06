import { beforeEach, describe, expect, it } from 'vitest';
import { parseOrder } from '@accords/engine';
import type { GameState } from '@accords/engine';
import {
  adminSql,
  anonymousClient,
  inviteCode,
  newPlayer,
  passDeadline,
  resolveNow,
} from './support';
import { seatsToPrompt } from '../src/host';

// Ada (Host) is England, Bo is France, Cy is Germany; the other Nations are in Civil Disorder.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const cy = await newPlayer('Cy');
  const dee = await newPlayer('Dee');
  const gameId = await ada.service.createGame('Host tools', {
    nation_assignment: 'pick',
    orders_minutes: 60,
  });
  const code = await inviteCode(ada, gameId);
  await bo.service.joinGame(code);
  await cy.service.joinGame(code);
  await ada.service.claimNation(gameId, 'england');
  await bo.service.claimNation(gameId, 'france');
  await cy.service.claimNation(gameId, 'germany');
  const phaseId = await ada.service.startGame(gameId);
  return { ada, bo, cy, dee, gameId, phaseId };
}
type T = Awaited<ReturnType<typeof startedGame>>;

const current = async (t: T) => (await t.ada.service.getGame(t.gameId))?.current_phase_id as string;
const missedOf = async (t: T, nation: string) =>
  (await t.ada.service.listSeats(t.gameId)).find((s) => s.nation === nation)?.missed_count;
const deadlineOf = async (t: T) =>
  new Date(
    (await t.ada.service.listPhases(t.gameId)).find((p) => p.id === t.phaseId)?.deadline ?? 0,
  ).getTime();

// Resolves the current Phase at its Deadline with only England playing.
async function missedRound(t: T) {
  const id = await current(t);
  await t.ada.service.saveOrders(id, [], true);
  await passDeadline(id);
  await resolveNow(id);
}

describe('Missed Orders and the Host prompt', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('counts Phases in a row, prompts the Host after two, and resets on a submit', async () => {
    await missedRound(t);
    expect(await missedOf(t, 'france')).toBe(1);
    const game = (await t.ada.service.getGame(t.gameId))!;
    expect(seatsToPrompt(game, await t.ada.service.listSeats(t.gameId), t.ada.id)).toEqual([]);

    await missedRound(t);
    const seats = await t.ada.service.listSeats(t.gameId);
    const prompted = seatsToPrompt(game, seats, t.ada.id).map((s) => s.nation);
    expect(prompted.sort()).toEqual(['france', 'germany']);
    // Only the Host is asked, and Civil Disorder Seats never are.
    expect(seatsToPrompt(game, seats, t.bo.id)).toEqual([]);

    // Even a Host who missed twice is not asked to give away their own Nation.
    const hostSeat = seats.find((s) => s.nation === 'england')!;
    const hostMissed = seats.map((s) => (s === hostSeat ? { ...s, missed_count: 3 } : s));
    expect(seatsToPrompt(game, hostMissed, t.ada.id).map((s) => s.nation)).not.toContain('england');

    await t.bo.service.setSubmitted(await current(t), true);
    await t.ada.service.setSubmitted(await current(t), true);
    await passDeadline(await current(t));
    await resolveNow(await current(t));
    expect(await missedOf(t, 'france')).toBe(0);
    expect(await missedOf(t, 'germany')).toBe(3);
  });
});

describe('pause and resume', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('refuses Orders and does not resolve while paused, then play carries on', async () => {
    await t.ada.service.setPaused(t.gameId, true);
    expect((await t.bo.service.getGame(t.gameId))?.paused).toBe(true);
    await expect(t.bo.service.saveOrders(t.phaseId, [], false)).rejects.toThrow(/paused/);
    await passDeadline(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: false, reason: 'Game paused' }]);

    await t.ada.service.setPaused(t.gameId, false);
    expect((await t.bo.service.getGame(t.gameId))?.paused).toBe(false);
    // Resuming wakes the server's resolver, which may get there before resolveNow.
    await passDeadline(t.phaseId);
    await resolveNow(t.phaseId);
    expect((await t.bo.service.getGame(t.gameId))?.current_phase_id).not.toBe(t.phaseId);
  });

  it('puts the Deadline back by the length of the pause', async () => {
    await t.ada.service.setPaused(t.gameId, true);
    // Pretend the pause began 30 minutes ago.
    await adminSql(
      `update public.games set paused_at = now() - interval '30 minutes' where id = '${t.gameId}'`,
    );
    const before = await deadlineOf(t);
    await t.ada.service.setPaused(t.gameId, false);
    const gained = ((await deadlineOf(t)) - before) / 60_000;
    expect(gained).toBeGreaterThan(29.9);
    expect(gained).toBeLessThan(31);
    // Players can play again.
    await t.bo.service.setSubmitted(t.phaseId, true);
  });
});

describe('extending the Deadline', () => {
  it('adds time to the open Phase for everyone', async () => {
    const t = await startedGame();
    const before = await deadlineOf(t);
    await t.ada.service.extendDeadline(t.gameId, 120);
    const added = ((await deadlineOf(t)) - before) / 60_000;
    expect(added).toBeCloseTo(120, 0);
    const seenByBo = (await t.bo.service.listPhases(t.gameId))[0];
    expect(new Date(seenByBo?.deadline ?? 0).getTime()).toBe(await deadlineOf(t));
  });

  it('counts from now when the Deadline has already passed, and rejects silly lengths', async () => {
    const t = await startedGame();
    await passDeadline(t.phaseId);
    await t.ada.service.setPaused(t.gameId, true);
    await t.ada.service.extendDeadline(t.gameId, 30);
    const minutes = ((await deadlineOf(t)) - Date.now()) / 60_000;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThan(31);
    await expect(t.ada.service.extendDeadline(t.gameId, 0)).rejects.toThrow(/Extend by/);
    await expect(t.ada.service.extendDeadline(t.gameId, 99999)).rejects.toThrow(/Extend by/);
  });
});

describe('reassigning a Nation', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('hands the Nation to a new Player by invite link; the old Player loses access', async () => {
    await t.bo.service.saveOrders(t.phaseId, [parseOrder('A par - bur', 'france')]);
    const code = await t.ada.service.reassignNation(t.gameId, 'france');

    // The old Player is out: no Game, no Seats, no Orders.
    expect(await t.bo.service.getGame(t.gameId)).toBeNull();
    expect(await t.bo.service.listSeats(t.gameId)).toEqual([]);
    expect(await t.bo.service.listOrders(t.phaseId)).toEqual([]);
    await expect(t.bo.service.saveOrders(t.phaseId, [], false)).rejects.toThrow(/Seat/);
    // The Nation waits in Civil Disorder, with no inherited Orders, and only the Host sees the code.
    expect(
      (await t.ada.service.listSeats(t.gameId)).find((s) => s.nation === 'france'),
    ).toMatchObject({
      user_id: null,
      missed_count: 0,
    });
    expect(await t.ada.service.seatInvites(t.gameId)).toEqual([{ nation: 'france', code }]);
    expect(await t.cy.service.seatInvites(t.gameId)).toEqual([]);
    const phase = (await t.ada.service.listPhases(t.gameId))[0];
    expect((phase?.state_before as GameState).civilDisorder).toContain('france');

    // The new Player previews the link, joins, and holds the Seat.
    expect(await t.dee.service.previewInvite(code)).toMatchObject({
      name: 'Host tools',
      seat_nation: 'france',
      is_member: false,
    });
    expect(await t.dee.service.joinGame(code)).toBe(t.gameId);
    const seat = (await t.dee.service.listSeats(t.gameId)).find((s) => s.nation === 'france');
    expect(seat?.user_id).toBe(t.dee.id);
    expect(await t.dee.service.listOrders(t.phaseId)).toEqual([]);
    const after = (await t.dee.service.listPhases(t.gameId))[0];
    expect((after?.state_before as GameState).civilDisorder).not.toContain('france');
    // The new Player can give Orders; the code is spent.
    await t.dee.service.saveOrders(t.phaseId, [parseOrder('A par - pic', 'france')], true);
    expect(await t.ada.service.seatInvites(t.gameId)).toEqual([]);
    await expect(t.cy.service.joinGame(code)).rejects.toThrow(/not valid/);
  });

  it('refuses a second Nation for someone who already has one, and a Computer Seat', async () => {
    const code = await t.ada.service.reassignNation(t.gameId, 'france');
    await expect(t.cy.service.joinGame(code)).rejects.toThrow(/already hold/);
    const host = await newPlayer('Host2');
    const game = await host.service.createGame('Bots', { computer_nations: ['turkey'] });
    await expect(host.service.reassignNation(game, 'turkey')).rejects.toThrow(/not in play/);
    await expect(t.ada.service.reassignNation(t.gameId, 'england')).rejects.toThrow(/own Nation/);
  });

  it('can leave the Nation in Civil Disorder instead', async () => {
    await t.ada.service.leaveInCivilDisorder(t.gameId, 'germany');
    expect(await t.cy.service.getGame(t.gameId)).toBeNull();
    const seats = await t.ada.service.listSeats(t.gameId);
    expect(seats.find((s) => s.nation === 'germany')).toMatchObject({ user_id: null });
    expect(await t.ada.service.seatInvites(t.gameId)).toEqual([]);
    // The Phase resolves without Germany, and Germany's Units hold.
    await t.ada.service.saveOrders(t.phaseId, [], true);
    await t.bo.service.saveOrders(t.phaseId, [], true);
    await resolveNow(t.phaseId);
    const phases = await t.ada.service.listPhases(t.gameId);
    expect(phases).toHaveLength(2);
    expect((phases[1]?.state_before as GameState).civilDisorder).toContain('germany');
  });
});

describe('only the Host may use Host tools', () => {
  it('refuses Players, outsiders and signed-out callers every Host action', async () => {
    const t = await startedGame();
    for (const who of [t.bo, t.dee]) {
      const s = who.service;
      const refusal = /Only the Host|not in that Game/;
      await expect(s.setPaused(t.gameId, true)).rejects.toThrow(refusal);
      await expect(s.extendDeadline(t.gameId, 60)).rejects.toThrow(refusal);
      await expect(s.reassignNation(t.gameId, 'germany')).rejects.toThrow(refusal);
      await expect(s.leaveInCivilDisorder(t.gameId, 'germany')).rejects.toThrow(refusal);
    }
    // Nothing changed.
    const game = await t.ada.service.getGame(t.gameId);
    expect(game?.paused).toBe(false);
    expect((await t.ada.service.listSeats(t.gameId)).filter((s) => s.user_id)).toHaveLength(3);
    expect(await t.ada.service.seatInvites(t.gameId)).toEqual([]);
    expect(await t.bo.service.seatInvites(t.gameId)).toEqual([]);

    await expect(
      anonymousClient()('POST', 'rpc/set_paused', { p_game: t.gameId, p_paused: true }),
    ).rejects.toThrow('Not signed in');
  });

  it('refuses Host tools in a Game that is not in play', async () => {
    const host = await newPlayer('Early');
    const lobby = await host.service.createGame('Lobby');
    await expect(host.service.setPaused(lobby, true)).rejects.toThrow(/not in play/);
  });
});
