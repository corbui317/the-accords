import { describe, expect, it, vi } from 'vitest';
import type { GameState } from '@accords/engine';
import { adminSql, inviteCode, newPlayer, resolveNow } from './support';
import type { TestPlayer } from './support';

// Computer Seats play for themselves: the server submits their Orders when a Phase opens.

const england = 'england';

async function computerGame(computers: string[], name = 'Computers') {
  const ada = await newPlayer('Ada');
  const gameId = await ada.service.createGame(name, {
    nation_assignment: 'pick',
    orders_minutes: 60,
    computer_nations: computers,
  });
  await ada.service.claimNation(gameId, england);
  const phaseId = await ada.service.startGame(gameId);
  return { ada, gameId, phaseId };
}

const others = (except: string[]) =>
  ['austria', 'france', 'germany', 'italy', 'russia', 'turkey'].filter((n) => !except.includes(n));

const computerOrders = (phaseId: string) =>
  adminSql<{ nation: string; submitted: boolean; orders: unknown[] }>(
    `select s.nation, o.submitted, o.orders from public.orders o
     join public.seats s on s.id = o.seat_id where o.phase_id = '${phaseId}' and s.kind = 'computer'
     order by s.nation`,
  );

async function waitFor<T>(what: () => Promise<T>, done: (v: T) => boolean): Promise<T> {
  let value!: T;
  await vi.waitFor(
    async () => {
      value = await what();
      expect(done(value)).toBe(true);
    },
    { timeout: 20_000, interval: 250 },
  );
  return value;
}

const currentPhase = async (p: TestPlayer, gameId: string) =>
  (await p.service.getGame(gameId))!.current_phase_id as string;

describe('Computer Seats', () => {
  it('submit their Orders when the Game starts, and are not in Civil Disorder', async () => {
    const t = await computerGame(['france', 'germany']);
    const rows = await waitFor(
      () => computerOrders(t.phaseId),
      (r) => r.length === 2,
    );
    expect(rows.map((r) => r.nation)).toEqual(['france', 'germany']);
    for (const r of rows) {
      expect(r.submitted).toBe(true);
      expect(r.orders.length).toBeGreaterThan(0);
    }
    const phase = (await t.ada.service.listPhases(t.gameId))[0]!;
    expect((phase.state_before as GameState).civilDisorder.sort()).toEqual(
      others(['france', 'germany']),
    );
    // Players do not see a Computer's Orders before the Phase is resolved.
    expect(await t.ada.service.listOrders(t.phaseId)).toEqual([]);
  });

  it('play the next Phase too, and the Phase resolves with them once the Player has submitted', async () => {
    const t = await computerGame(['france', 'germany']);
    await waitFor(
      () => computerOrders(t.phaseId),
      (r) => r.length === 2,
    );
    await t.ada.service.setSubmitted(t.phaseId, true);
    const next = await waitFor(
      () => currentPhase(t.ada, t.gameId),
      (id) => id !== t.phaseId,
    );
    // Their Orders were part of the resolution, and are now public history.
    expect((await t.ada.service.listOrders(t.phaseId)).length).toBeGreaterThanOrEqual(2);
    // The new Phase opened with Computer Orders again if they have anything to order.
    const phase = (await t.ada.service.listPhases(t.gameId)).find((p) => p.id === next)!;
    if (phase.kind === 'orders') {
      await waitFor(
        () => computerOrders(next),
        (r) => r.length === 2,
      );
    }
  });

  it('are handed over to a Computer at any time, who submits at once', async () => {
    const ada = await newPlayer('Ada');
    const bo = await newPlayer('Bo');
    const gameId = await ada.service.createGame('Hand over', {
      nation_assignment: 'pick',
      orders_minutes: 60,
    });
    await bo.service.joinGame(await inviteCode(ada, gameId));
    await ada.service.claimNation(gameId, england);
    await bo.service.claimNation(gameId, 'france');
    const phaseId = await ada.service.startGame(gameId);
    expect(await computerOrders(phaseId)).toEqual([]);
    await bo.service.saveOrders(phaseId, [], true);

    await expect(bo.service.handToComputer(gameId, 'germany')).rejects.toThrow(/Host/);
    await expect(ada.service.handToComputer(gameId, england)).rejects.toThrow(/own Nation/);
    await ada.service.handToComputer(gameId, 'france');

    // Bo is out; France is a Computer with its own Orders, not Bo's, and not in Civil Disorder.
    expect(await bo.service.getGame(gameId)).toBeNull();
    const seat = (await ada.service.listSeats(gameId)).find((s) => s.nation === 'france')!;
    expect(seat).toMatchObject({ kind: 'computer', user_id: null });
    const rows = await waitFor(
      () => computerOrders(phaseId),
      (r) => r.length === 1,
    );
    expect(rows[0]).toMatchObject({ nation: 'france', submitted: true });
    const phase = (await ada.service.listPhases(gameId))[0]!;
    expect((phase.state_before as GameState).civilDisorder).not.toContain('france');
    await expect(ada.service.handToComputer(gameId, 'france')).rejects.toThrow(/already/);
  });

  it('are handed to a new Player by invite link', async () => {
    const t = await computerGame(['france']);
    const dee = await newPlayer('Dee');
    await waitFor(
      () => computerOrders(t.phaseId),
      (r) => r.length === 1,
    );
    await expect(t.ada.service.handToPlayer(t.gameId, england)).rejects.toThrow(/not a Computer/);
    const code = await t.ada.service.handToPlayer(t.gameId, 'france');

    // The Computer's Orders are gone and the Nation waits for its Player in Civil Disorder.
    expect(await computerOrders(t.phaseId)).toEqual([]);
    expect(await t.ada.service.seatInvites(t.gameId)).toEqual([{ nation: 'france', code }]);
    const waiting = (await t.ada.service.listPhases(t.gameId))[0]!;
    expect((waiting.state_before as GameState).civilDisorder).toContain('france');

    await dee.service.joinGame(code);
    const seat = (await dee.service.listSeats(t.gameId)).find((s) => s.nation === 'france')!;
    expect(seat).toMatchObject({ kind: 'player', user_id: dee.id });
    await dee.service.saveOrders(t.phaseId, [], true);
    expect(await computerOrders(t.phaseId)).toEqual([]);
  });

  describe('voting on a Draw', () => {
    async function threePlayers(name: string, computers: string[] = []) {
      const ada = await newPlayer('Ada');
      const bo = await newPlayer('Bo');
      const cy = await newPlayer('Cy');
      const gameId = await ada.service.createGame(name, {
        nation_assignment: 'pick',
        orders_minutes: 60,
        computer_nations: computers,
      });
      const code = await inviteCode(ada, gameId);
      await bo.service.joinGame(code);
      await cy.service.joinGame(code);
      await ada.service.claimNation(gameId, england);
      await bo.service.claimNation(gameId, 'france');
      await cy.service.claimNation(gameId, 'italy');
      await ada.service.startGame(gameId);
      return { ada, bo, cy, gameId };
    }

    it('end the Game in a Draw when handing a Nation to a Computer completes the agreement', async () => {
      const t = await threePlayers('Draw by hand-over');
      await t.ada.service.voteDraw(t.gameId, true);
      await t.bo.service.voteDraw(t.gameId, true);
      expect((await t.ada.service.getGame(t.gameId))?.status).toBe('active');
      // Italy's Player goes; the Computer then agrees with everyone who is left.
      await t.ada.service.handToComputer(t.gameId, 'italy');
      expect((await t.ada.service.getGame(t.gameId))?.status).toBe('finished');
    });

    it('end the Game in a Draw when the one Player who had not agreed is let go', async () => {
      const t = await threePlayers('Draw by leaving', ['germany']);
      await t.ada.service.voteDraw(t.gameId, true);
      await t.bo.service.voteDraw(t.gameId, true);
      const seats = await t.ada.service.listSeats(t.gameId);
      const votes = await t.ada.service.listDrawVotes(
        (await t.ada.service.listPhases(t.gameId))[0]!.id,
      );
      // The Computer said no while Cy had not voted.
      expect(
        votes.find((v) => v.seat_id === seats.find((s) => s.nation === 'germany')!.id)?.agree,
      ).toBe(false);
      await t.ada.service.reassignNation(t.gameId, 'italy');
      expect((await t.ada.service.getGame(t.gameId))?.status).toBe('finished');
    });

    it('vote yes only once every Player has, so they never force or block a Draw', async () => {
      const ada = await newPlayer('Ada');
      const bo = await newPlayer('Bo');
      const gameId = await ada.service.createGame('Draw with Computers', {
        nation_assignment: 'pick',
        orders_minutes: 60,
        computer_nations: ['germany', 'italy'],
      });
      await bo.service.joinGame(await inviteCode(ada, gameId));
      await ada.service.claimNation(gameId, england);
      await bo.service.claimNation(gameId, 'france');
      const phaseId = await ada.service.startGame(gameId);
      const votes = async () =>
        Object.fromEntries(
          (await ada.service.listDrawVotes(phaseId)).map((v) => [v.seat_id, v.agree]),
        );
      const seats = await ada.service.listSeats(gameId);
      const id = (n: string) => seats.find((s) => s.nation === n)!.id;

      // Computers do not vote on their own.
      expect(await votes()).toEqual({});

      // One Player's yes is not enough: the Computers say no.
      await ada.service.voteDraw(gameId, true);
      expect(await votes()).toEqual({
        [id(england)]: true,
        [id('germany')]: false,
        [id('italy')]: false,
      });
      expect((await ada.service.getGame(gameId))?.status).toBe('active');

      // Every Player yes: the Computers say yes and the Game ends with the last Player's vote.
      expect(await bo.service.voteDraw(gameId, true)).toBe(true);
      expect(await votes()).toMatchObject({ [id('germany')]: true, [id('italy')]: true });
      expect((await ada.service.getGame(gameId))?.status).toBe('finished');
    });

    it('turn to no again when a Player changes their mind', async () => {
      const ada = await newPlayer('Ada');
      const bo = await newPlayer('Bo');
      const gameId = await ada.service.createGame('Draw wobble', {
        nation_assignment: 'pick',
        orders_minutes: 60,
        computer_nations: ['germany'],
      });
      await bo.service.joinGame(await inviteCode(ada, gameId));
      await ada.service.claimNation(gameId, england);
      await bo.service.claimNation(gameId, 'france');
      const phaseId = await ada.service.startGame(gameId);
      await ada.service.voteDraw(gameId, true);
      await ada.service.voteDraw(gameId, false);
      expect((await ada.service.listDrawVotes(phaseId)).every((v) => !v.agree)).toBe(true);
    });
  });

  it('play a whole Game with one Player and six Computers for several Phases', async () => {
    const t = await computerGame(others([]));
    expect(
      (await t.ada.service.listSeats(t.gameId)).filter((s) => s.kind === 'computer'),
    ).toHaveLength(6);
    let phaseId = t.phaseId;
    for (let i = 0; i < 4; i++) {
      // Submit if the Player has Orders to give; otherwise the Phase resolves by itself.
      await t.ada.service.setSubmitted(phaseId, true).catch(() => undefined);
      const next = await waitFor(
        () => currentPhase(t.ada, t.gameId),
        (id) => id !== phaseId,
      );
      // The Computers' Orders took part and are public history now.
      expect((await t.ada.service.listOrders(phaseId)).length).toBeGreaterThan(0);
      phaseId = next;
    }
    const phases = await t.ada.service.listPhases(t.gameId);
    expect(phases.filter((p) => p.resolved_at).length).toBeGreaterThanOrEqual(4);
    // No Phase waited for a Deadline.
    expect(await resolveNow(phaseId)).toMatchObject([{ resolved: false }]);
  });
  it('keep the Orders they have submitted, not rewriting them or waking the resolver again', async () => {
    const t = await computerGame(['france']);
    const rows = await waitFor(
      () => computerOrders(t.phaseId),
      (r) => r.length === 1,
    );
    const stamp = () =>
      adminSql<{ updated_at: string }>(
        `select updated_at::text from public.orders where phase_id = '${t.phaseId}'`,
      );
    const before = await stamp();
    const seat = await adminSql<{ id: string }>(
      `select id from public.seats where nation = 'france' and kind = 'computer'
       and game_id = '${t.gameId}'`,
    );
    await adminSql(`select public.play_computer('${t.phaseId}', '${seat[0]!.id}', '[]'::jsonb)`);
    expect(await stamp()).toEqual(before);
    expect((await computerOrders(t.phaseId))[0]!.orders).toEqual(rows[0]!.orders);
  });
});
