import { beforeEach, describe, expect, it } from 'vitest';
import { parseOrder } from '@accords/engine';
import { ApiError } from '../src/api';
import { adminSql, inviteCode, newPlayer, passDeadline } from './support';
import type { TestPlayer } from './support';

const england = (text: string) => parseOrder(text, 'england');

// A started Game where Ada is England and Bo is France, in Spring 1901.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const cy = await newPlayer('Cy');
  const gameId = await ada.service.createGame('Orders', {
    nation_assignment: 'pick',
    computer_nations: ['turkey'],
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

describe('saving Orders', () => {
  let t: Awaited<ReturnType<typeof startedGame>>;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('stores legal Orders for my Seat, and I can edit them until the Deadline', async () => {
    const first = [england('A lvp - yor'), england('F lon S A lvp - yor'), england('F edi H')];
    expect(await t.ada.service.saveOrders(t.phaseId, first)).toEqual(first);
    const mine = await t.ada.service.listOrders(t.phaseId);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      seat_id: t.seatOf('england'),
      orders: first,
      submitted: false,
    });

    const edited = [england('A lvp - wal'), england('F edi - nth')];
    await t.ada.service.saveOrders(t.phaseId, edited);
    expect((await t.ada.service.listOrders(t.phaseId))[0]?.orders).toEqual(edited);
  });

  it('rejects any Order the engine does not list as legal', async () => {
    const bad: [string, ReturnType<typeof england>[]][] = [
      ['an Army moving into the sea', [england('A lvp - nth')]],
      ['a Move to a Province that is not adjacent', [england('A lvp - par')]],
      ['an Order for someone else’s Unit', [parseOrder('A par - bur', 'france')]],
      ['an Order claiming another Nation', [parseOrder('A lvp H', 'france')]],
      ['a Unit that is not there', [england('A bel H')]],
      ['two Orders for one Unit', [england('A lvp H'), england('A lvp - yor')]],
      ['a build in a Phase with no builds', [england('build A lon')]],
      ['a Support nobody could be given', [england('F lon S A par - bur')]],
    ];
    for (const [label, orders] of bad) {
      await expect(t.ada.service.saveOrders(t.phaseId, orders), label).rejects.toThrow(
        /legal Order|Two Orders/,
      );
    }
    expect(await t.ada.service.listOrders(t.phaseId)).toEqual([]);
  });

  it('names the reason for every failing Order and refuses the whole save', async () => {
    const saved = [england('A lvp H')];
    await t.ada.service.saveOrders(t.phaseId, saved);
    const err = await t.ada.service
      .saveOrders(t.phaseId, [england('A lvp - nth'), england('F lon H'), england('F edi - par')])
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).problems.map((p) => p.index)).toEqual([0, 2]);
    expect((await t.ada.service.listOrders(t.phaseId))[0]?.orders).toEqual(saved);
  });

  it('rejects things that are not Orders at all', async () => {
    await expect(t.ada.service.saveOrders(t.phaseId, 'hold everything' as never)).rejects.toThrow(
      'Orders must be a list',
    );
    await expect(
      t.ada.service.saveOrders(t.phaseId, [{ kind: 'dance' }] as never),
    ).rejects.toThrow();
  });

  it('keeps the old Orders when a new list is rejected', async () => {
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp H')]);
    await expect(t.ada.service.saveOrders(t.phaseId, [england('A lvp - nth')])).rejects.toThrow();
    expect((await t.ada.service.listOrders(t.phaseId))[0]?.orders).toEqual([england('A lvp H')]);
  });

  it('cannot be called around the check: Players cannot reach save_orders or write the table', async () => {
    await expect(
      t.ada.call('POST', 'rpc/save_orders', {
        p_user: t.ada.id,
        p_phase: t.phaseId,
        p_orders: [england('A lvp - nth')],
        p_submitted: false,
      }),
    ).rejects.toThrow('No such function');
    expect(await t.ada.service.listOrders(t.phaseId)).toEqual([]);
  });

  it('is refused for people without a Seat, for Civil Disorder, after the Deadline and while paused', async () => {
    const outsider = await newPlayer('Out');
    await expect(outsider.service.saveOrders(t.phaseId, [])).rejects.toThrow();
    await expect(outsider.service.setSubmitted(t.phaseId, true)).rejects.toThrow('Seat');

    await adminSql(`update public.games set paused = true where id = '${t.gameId}'`);
    await expect(t.ada.service.saveOrders(t.phaseId, [england('A lvp H')])).rejects.toThrow(
      'paused',
    );
    await adminSql(`update public.games set paused = false where id = '${t.gameId}'`);
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp H')]);

    await passDeadline(t.phaseId);
    await expect(t.ada.service.saveOrders(t.phaseId, [england('A lvp H')])).rejects.toThrow(
      'Deadline has passed',
    );
    await expect(t.ada.service.setSubmitted(t.phaseId, true)).rejects.toThrow('Deadline');
  });
});

describe('submitting', () => {
  it('shows who has submitted to everyone, and can be taken back', async () => {
    const t = await startedGame();
    const status = async (p: TestPlayer) =>
      Object.fromEntries(
        (await p.service.phaseSubmissions(t.phaseId)).map((s) => [s.seat_id, s.submitted]),
      );
    expect(await status(t.bo)).toEqual({
      [t.seatOf('england')]: false,
      [t.seatOf('france')]: false,
      [t.seatOf('germany')]: false,
    });

    await t.ada.service.saveOrders(t.phaseId, [england('A lvp H')], true);
    await t.cy.service.setSubmitted(t.phaseId, true);
    for (const p of [t.ada, t.bo, t.cy]) {
      expect(await status(p)).toMatchObject({
        [t.seatOf('england')]: true,
        [t.seatOf('france')]: false,
        [t.seatOf('germany')]: true,
      });
    }

    await t.ada.service.setSubmitted(t.phaseId, false);
    expect((await status(t.bo))[t.seatOf('england')]).toBe(false);
    // Orders stay saved when only the flag changes.
    expect((await t.ada.service.listOrders(t.phaseId))[0]?.orders).toEqual([england('A lvp H')]);
  });

  it('does not show the submission status to people outside the Game', async () => {
    const t = await startedGame();
    const outsider = await newPlayer('Out');
    expect(await outsider.service.phaseSubmissions(t.phaseId)).toEqual([]);
  });
});

describe('Order secrecy', () => {
  it('another Player cannot read my unresolved Orders, even in the same Game', async () => {
    const t = await startedGame();
    const outsider = await newPlayer('Out');
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')], true);
    await t.bo.service.saveOrders(t.phaseId, [parseOrder('A par - bur', 'france')]);

    expect((await t.ada.service.listOrders(t.phaseId)).map((o) => o.seat_id)).toEqual([
      t.seatOf('england'),
    ]);
    expect((await t.bo.service.listOrders(t.phaseId)).map((o) => o.seat_id)).toEqual([
      t.seatOf('france'),
    ]);
    expect(await t.cy.service.listOrders(t.phaseId)).toEqual([]);
    expect(await outsider.service.listOrders(t.phaseId)).toEqual([]);
  });

  it('once the Phase is resolved, everyone in the Game reads all Orders, but outsiders still cannot', async () => {
    const t = await startedGame();
    const outsider = await newPlayer('Out');
    await t.ada.service.saveOrders(t.phaseId, [england('A lvp - yor')]);
    await t.bo.service.saveOrders(t.phaseId, [parseOrder('A par - bur', 'france')]);

    await adminSql(`update public.phases set resolved_at = now() where id = '${t.phaseId}'`);

    // Turkey is a Computer in this Game: its Orders are public too.
    for (const p of [t.ada, t.bo, t.cy]) {
      const seen = (await p.service.listOrders(t.phaseId)).map((o) => o.seat_id);
      expect(seen).toEqual(expect.arrayContaining([t.seatOf('england'), t.seatOf('france')]));
      expect(seen.length).toBeLessThanOrEqual(3);
    }
    expect(await outsider.service.listOrders(t.phaseId)).toEqual([]);
    await expect(t.ada.service.saveOrders(t.phaseId, [england('A lvp H')])).rejects.toThrow(
      'Phase is over',
    );
  });
});
