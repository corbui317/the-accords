import { beforeEach, describe, expect, it } from 'vitest';
import type { GameState } from '@accords/engine';
import { admin, inviteCode, newPlayer, passDeadline, resolveNow } from './support';

// Ada (Host) is England, Bo is France, Cy is Germany; the other Nations are in Civil Disorder.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const cy = await newPlayer('Cy');
  const gameId = await ada.service.createGame('Draw night', {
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
  return { ada, bo, cy, gameId, phaseId };
}
type T = Awaited<ReturnType<typeof startedGame>>;

const statusOf = async (t: T) => (await t.ada.service.getGame(t.gameId))?.status;

describe('voting for a Draw', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('ends the Game when every Nation with a Player votes yes, and stops the Deadline', async () => {
    expect(await t.ada.service.voteDraw(t.gameId, true)).toBe(false);
    expect(await t.bo.service.voteDraw(t.gameId, true)).toBe(false);
    expect(await statusOf(t)).toBe('active');
    expect(await t.cy.service.voteDraw(t.gameId, true)).toBe(true);

    const game = (await t.ada.service.getGame(t.gameId))!;
    expect(game.status).toBe('finished');
    const phase = (await t.ada.service.listPhases(t.gameId)).find((p) => p.id === t.phaseId)!;
    expect(phase.resolved_at).not.toBeNull();
    expect((phase.state_before as GameState).winner).toBeUndefined();

    // Nothing more resolves, even past the Deadline, and Orders are refused.
    await passDeadline(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: false }]);
    await expect(t.ada.service.setSubmitted(t.phaseId, true)).rejects.toThrow(/not in play/);
    await expect(t.bo.service.voteDraw(t.gameId, false)).rejects.toThrow(/not in play/);
  });

  it('does not end the Game when a Nation votes no', async () => {
    await t.ada.service.voteDraw(t.gameId, true);
    await t.bo.service.voteDraw(t.gameId, true);
    expect(await t.cy.service.voteDraw(t.gameId, false)).toBe(false);
    expect(await statusOf(t)).toBe('active');
    // Changing a mind to yes then ends it.
    expect(await t.cy.service.voteDraw(t.gameId, true)).toBe(true);
    expect(await statusOf(t)).toBe('finished');
  });

  it('does not end the Game while a vote is missing', async () => {
    await t.ada.service.voteDraw(t.gameId, true);
    await t.bo.service.voteDraw(t.gameId, true);
    expect(await statusOf(t)).toBe('active');
    const votes = await t.cy.service.listDrawVotes(t.phaseId);
    expect(votes.filter((v) => v.agree)).toHaveLength(2);
  });

  it('resets the votes when a new Phase starts', async () => {
    await t.ada.service.voteDraw(t.gameId, true);
    await t.bo.service.voteDraw(t.gameId, true);
    await passDeadline(t.phaseId);
    expect(await resolveNow(t.phaseId)).toMatchObject([{ resolved: true }]);
    const next = (await t.ada.service.getGame(t.gameId))!.current_phase_id as string;
    expect(next).not.toBe(t.phaseId);
    expect(await t.ada.service.listDrawVotes(next)).toEqual([]);
    // Cy's yes alone is not enough: the earlier votes no longer count.
    expect(await t.cy.service.voteDraw(t.gameId, true)).toBe(false);
    expect(await statusOf(t)).toBe('active');
  });

  it('does not ask a Nation that is out of the Game, and ignores Civil Disorder', async () => {
    const { data: phase } = await admin()
      .from('phases')
      .select('state_before')
      .eq('id', t.phaseId)
      .single();
    const state = phase?.state_before as GameState;
    await admin()
      .from('phases')
      .update({ state_before: { ...state, eliminated: ['germany'] } })
      .eq('id', t.phaseId);
    await expect(t.cy.service.voteDraw(t.gameId, true)).rejects.toThrow(/out of the Game/);
    await t.ada.service.voteDraw(t.gameId, true);
    expect(await t.bo.service.voteDraw(t.gameId, true)).toBe(true);
  });

  it('is refused for outsiders, while paused, and before the Game starts', async () => {
    const outsider = await newPlayer('Out');
    await expect(outsider.service.voteDraw(t.gameId, true)).rejects.toThrow(/not in that Game/);
    await t.ada.service.setPaused(t.gameId, true);
    await expect(t.bo.service.voteDraw(t.gameId, true)).rejects.toThrow(/paused/);
    await t.ada.service.setPaused(t.gameId, false);

    const lobby = await t.ada.service.createGame('Not started');
    await expect(t.ada.service.voteDraw(lobby, true)).rejects.toThrow(/Seat|not in play/);
  });

  it('shows votes to the Game’s members only, and nobody can write them directly', async () => {
    await t.ada.service.voteDraw(t.gameId, true);
    const outsider = await newPlayer('Out2');
    expect(await outsider.service.listDrawVotes(t.phaseId)).toEqual([]);
    expect(await t.bo.service.listDrawVotes(t.phaseId)).toHaveLength(1);
    const forged = await t.bo.client.from('draw_votes').insert({
      phase_id: t.phaseId,
      seat_id: crypto.randomUUID(),
      game_id: t.gameId,
      agree: true,
    });
    expect(forged.error).not.toBeNull();
    const { error } = await outsider.client.rpc('vote_draw', { p_game: t.gameId, p_agree: true });
    expect(error).not.toBeNull();
  });
});

describe('Draw votes and Seat changes (review)', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('does not hand a Player who takes over a Nation the old Player’s vote', async () => {
    const dee = await newPlayer('Dee');
    await t.bo.service.voteDraw(t.gameId, true);
    await t.ada.service.voteDraw(t.gameId, true);

    const code = await t.ada.service.reassignNation(t.gameId, 'france');
    expect(await t.ada.service.listDrawVotes(t.phaseId)).toHaveLength(1);
    await dee.service.joinGame(code);
    const votes = await t.ada.service.listDrawVotes(t.phaseId);
    const seats = await t.ada.service.listSeats(t.gameId);
    const france = seats.find((s) => s.nation === 'france')!;
    expect(votes.find((v) => v.seat_id === france.id)).toBeUndefined();

    // Cy's yes is not enough: the new France has not voted.
    expect(await t.cy.service.voteDraw(t.gameId, true)).toBe(false);
    expect(await statusOf(t)).toBe('active');
    expect(await dee.service.voteDraw(t.gameId, true)).toBe(true);
  });

  it('drops the vote of a Nation left in Civil Disorder', async () => {
    await t.bo.service.voteDraw(t.gameId, true);
    await t.ada.service.leaveInCivilDisorder(t.gameId, 'france');
    expect(await t.ada.service.listDrawVotes(t.phaseId)).toEqual([]);
  });
});
