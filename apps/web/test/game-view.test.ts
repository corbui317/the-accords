import { beforeEach, describe, expect, it } from 'vitest';
import { parseOrder } from '@accords/engine';
import { inviteCode, newPlayer, passDeadline, resolveNow } from './support';

// Ada (Host) is England, Bo is France; the rest are Computers. Spring 1901 is open.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const out = await newPlayer('Out');
  const gameId = await ada.service.createGame('View', {
    nation_assignment: 'pick',
    computer_nations: ['germany', 'italy', 'austria', 'russia', 'turkey'],
  });
  await bo.service.joinGame(await inviteCode(ada, gameId));
  await ada.service.claimNation(gameId, 'england');
  await bo.service.claimNation(gameId, 'france');
  const phaseId = await ada.service.startGame(gameId);
  return { ada, bo, out, gameId, phaseId };
}

describe('the Game view', () => {
  let t: Awaited<ReturnType<typeof startedGame>>;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('holds what the Game screen shows, with only my own Orders', async () => {
    await t.ada.service.saveOrders(t.phaseId, [parseOrder('A lvp H', 'england')], false);
    await t.bo.service.setSubmitted(t.phaseId, true);
    const view = (await t.ada.service.gameView(t.gameId))!;
    expect(view.game.id).toBe(t.gameId);
    expect(view.seats).toHaveLength(7);
    expect(view.members.map((m) => m.profiles?.display_name).sort()).toEqual(['Ada', 'Bo']);
    expect(view.phase?.id).toBe(t.phaseId);
    expect(view.my_orders?.orders).toHaveLength(1);
    expect(view.submissions.filter((s) => s.submitted)).toHaveLength(1);
    expect(view.past_phases).toEqual([]);
    expect((await t.bo.service.gameView(t.gameId))?.my_orders?.orders).toEqual([]);
  });

  it('has no Phase while the Game is in the lobby', async () => {
    const gameId = await t.ada.service.createGame('Lobby');
    const view = (await t.ada.service.gameView(gameId))!;
    expect(view.phase).toBeNull();
    expect(view.can_order).toBe(false);
    expect(view.past_phases).toEqual([]);
  });

  it('is null for someone who is not in the Game', async () => {
    expect(await t.out.service.gameView(t.gameId)).toBeNull();
  });

  it('shows seat invites to the Host only', async () => {
    await t.ada.service.reassignNation(t.gameId, 'france');
    expect((await t.ada.service.gameView(t.gameId))?.invites.map((i) => i.nation)).toEqual([
      'france',
    ]);
    // Only the Host has the invites; Bo lost his Seat and with it his place in the Game.
    expect(await t.bo.service.gameView(t.gameId)).toBeNull();
  });

  it('says whether I can order now exactly when save_orders accepts Orders', async () => {
    const orders = [parseOrder('A lvp H', 'england')];
    const canOrder = async () => (await t.ada.service.gameView(t.gameId))!.can_order;
    const accepted = () =>
      t.ada.service.saveOrders(t.phaseId, orders).then(
        () => true,
        () => false,
      );

    expect(await canOrder()).toBe(true);
    expect(await accepted()).toBe(true);

    await t.ada.service.setPaused(t.gameId, true);
    expect(await canOrder()).toBe(false);
    expect(await accepted()).toBe(false);
    await t.ada.service.setPaused(t.gameId, false);

    // A Seat left in Civil Disorder loses its Player: no view, and save_orders refuses too.
    await t.ada.service.leaveInCivilDisorder(t.gameId, 'france');
    expect(await t.bo.service.gameView(t.gameId)).toBeNull();
    expect(
      await t.bo.service.saveOrders(t.phaseId, [parseOrder('F bre H', 'france')]).then(
        () => true,
        () => false,
      ),
    ).toBe(false);

    await passDeadline(t.phaseId);
    expect(await canOrder()).toBe(false);
    expect(await accepted()).toBe(false);
  });

  it('is closed once the Phase is resolved, and lists it as past without its results', async () => {
    await t.ada.service.saveOrders(t.phaseId, [], true);
    await passDeadline(t.phaseId);
    await resolveNow(t.phaseId);
    const view = (await t.ada.service.gameView(t.gameId))!;
    expect(view.phase?.id).not.toBe(t.phaseId);
    const past = view.past_phases.find((p) => p.id === t.phaseId)!;
    expect(past.state_before).toBeTruthy();
    expect(past).not.toHaveProperty('results');
    expect(view.arrived_by).toBeTruthy();
    // History reads its results on demand.
    expect(await t.bo.service.phaseResults(t.phaseId)).toBeTruthy();
  });
});
