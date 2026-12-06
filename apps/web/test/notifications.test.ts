import { beforeAll, describe, expect, it } from 'vitest';
import {
  adminSql,
  deliveriesTo,
  fakePushSender,
  inviteCode,
  newPlayer,
  notifyNow,
  passDeadline,
  resolveNow,
  subscribe,
  waitFor,
} from './support';
import type { TestPlayer } from './support';

beforeAll(fakePushSender);

// Ada (Host) is England, Bo is France, Cy is Germany; the other Nations are in Civil Disorder.
// `watching` are the Players who turned notifications on before the Game started.
async function setup(watching: string[], minutes = 60) {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const cy = await newPlayer('Cy');
  const players: Record<string, TestPlayer> = { ada, bo, cy };
  for (const name of watching) await subscribe(players[name] as TestPlayer);
  const gameId = await ada.service.createGame('Notify night', {
    nation_assignment: 'pick',
    orders_minutes: minutes,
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

const kinds = async (p: TestPlayer) => (await deliveriesTo(p.id)).map((d) => d.kind);

describe('telling Players a Phase has started', () => {
  it('notifies the Seats that turned notifications on, once, and nobody else', async () => {
    const t = await setup(['ada', 'bo']);
    await waitFor(
      'both notices',
      async () => (await kinds(t.bo)).length > 0 && (await kinds(t.ada)).length > 0,
    );
    await notifyNow();
    await notifyNow();

    expect(await kinds(t.ada)).toEqual(['new_phase']);
    expect(await kinds(t.bo)).toEqual(['new_phase']);
    expect(await kinds(t.cy)).toEqual([]);
    const [notice] = await deliveriesTo(t.ada.id);
    expect(notice).toMatchObject({
      status: 'fake',
      payload: { title: 'Notify night', url: `/games/${t.gameId}` },
    });
    expect(notice?.payload.body).toContain('Spring 1901, orders Phase');
  });

  it('tells the Player on every device they turned notifications on', async () => {
    const ada = await newPlayer('Ada');
    const phone = await subscribe(ada);
    const laptop = await subscribe(ada);
    const gameId = await ada.service.createGame('Two devices');
    await ada.service.startGame(gameId);
    await waitFor('both devices', async () => (await deliveriesTo(ada.id)).length >= 2);
    expect((await deliveriesTo(ada.id)).map((d) => d.endpoint).sort()).toEqual(
      [phone.endpoint, laptop.endpoint].sort(),
    );
  });

  it('tells the Seats again when the next Phase opens', async () => {
    const t = await setup(['bo']);
    await waitFor('the first notice', async () => (await kinds(t.bo)).length === 1);
    await passDeadline(t.phaseId);
    await resolveNow(t.phaseId);
    await waitFor('the second notice', async () => (await kinds(t.bo)).length === 2);
    const deliveries = await deliveriesTo(t.bo.id);
    expect(deliveries[1]?.payload.body).toContain('Autumn 1901, orders Phase');
  });

  it('does not tell a Seat that has nothing to order', async () => {
    const t = await setup(['cy']);
    await waitFor('the first notice', async () => (await kinds(t.cy)).length === 1);
    // A retreat Phase where Germany has no dislodged Unit: nothing for Germany to do.
    const game = (await t.ada.service.getGame(t.gameId))!;
    const [phase] = await t.ada.service.listPhases(t.gameId);
    const state = phase!.state_before as { units: { nation: string }[] };
    const retreats = JSON.stringify({ ...state, phase: 'retreats', dislodged: [] });
    await adminSql(
      `update public.phases set kind = 'retreats', created_at = now(),
         state_before = '${retreats}' where id = '${game.current_phase_id}'`,
    );
    await notifyNow();
    expect(await kinds(t.cy)).toEqual(['new_phase']);
  });
});

describe('warning Seats before the Deadline', () => {
  async function nearDeadline(t: Awaited<ReturnType<typeof setup>>, inMinutes: number) {
    await adminSql(
      `update public.phases set deadline = now() + interval '${inMinutes} minutes'
       where id = '${t.phaseId}'`,
    );
  }

  it('warns only the Seats that have not submitted', async () => {
    const t = await setup(['ada', 'bo', 'cy']);
    await waitFor('the new Phase notices', async () => (await kinds(t.cy)).length === 1);
    await t.bo.service.saveOrders(t.phaseId, [], true);
    await nearDeadline(t, 10);
    await notifyNow();

    expect(await kinds(t.ada)).toEqual(['new_phase', 'deadline_soon']);
    expect(await kinds(t.cy)).toEqual(['new_phase', 'deadline_soon']);
    expect(await kinds(t.bo)).toEqual(['new_phase']);
    const warning = (await deliveriesTo(t.ada.id)).find((d) => d.kind === 'deadline_soon');
    expect(warning?.payload.body).toMatch(/ends in (9|10) minutes/);

    // Warned once only.
    await notifyNow();
    expect(await kinds(t.ada)).toEqual(['new_phase', 'deadline_soon']);
  });

  it('warns again about a new Deadline after the Host extends it or resumes the Game (review)', async () => {
    const t = await setup(['ada']);
    await waitFor('the new Phase notice', async () => (await kinds(t.ada)).length === 1);
    await nearDeadline(t, 3);
    await notifyNow();
    expect(await kinds(t.ada)).toEqual(['new_phase', 'deadline_soon']);

    await t.ada.service.extendDeadline(t.gameId, 10);
    await notifyNow();
    expect(await kinds(t.ada)).toEqual(['new_phase', 'deadline_soon', 'deadline_soon']);
    const second = (await deliveriesTo(t.ada.id)).filter((d) => d.kind === 'deadline_soon')[1];
    expect(second?.payload.body).toMatch(/ends in (12|13) minutes/);
    await notifyNow();
    expect(await kinds(t.ada)).toHaveLength(3);

    await t.ada.service.setPaused(t.gameId, true);
    await new Promise((r) => setTimeout(r, 1100));
    await t.ada.service.setPaused(t.gameId, false);
    await notifyNow();
    expect(await kinds(t.ada)).toHaveLength(4);
  });

  it('is quiet while the Deadline is still far off', async () => {
    const t = await setup(['ada'], 24 * 60);
    await waitFor('the new Phase notice', async () => (await kinds(t.ada)).length === 1);
    await notifyNow();
    expect(await kinds(t.ada)).toEqual(['new_phase']);
  });

  it('is quiet once the Deadline has passed or the Game is paused', async () => {
    const t = await setup(['ada', 'cy']);
    await waitFor('the new Phase notices', async () => (await kinds(t.cy)).length === 1);
    await t.ada.service.setPaused(t.gameId, true);
    await nearDeadline(t, 10);
    await notifyNow();
    expect(await kinds(t.ada)).toEqual(['new_phase']);

    // In one go: the server sends whenever another Game's Phase opens.
    await adminSql(
      `update public.phases set deadline = now() - interval '1 minute' where id = '${t.phaseId}';
       update public.games set paused = false where id = '${t.gameId}'`,
    );
    await notifyNow();
    expect(await kinds(t.cy)).toEqual(['new_phase']);
  });
});

describe('turning notifications off', () => {
  it('stops every notification for that device', async () => {
    const ada = await newPlayer('Ada');
    const phone = await subscribe(ada);
    await ada.service.removePushSubscription(phone.endpoint);
    const gameId = await ada.service.createGame('Quiet');
    const phaseId = await ada.service.startGame(gameId);
    await adminSql(
      `update public.phases set deadline = now() + interval '1 minute' where id = '${phaseId}'`,
    );
    await notifyNow();
    expect(await deliveriesTo(ada.id)).toEqual([]);
    expect(await ada.service.listPushSubscriptions()).toEqual([]);
  });
});

describe('who can see subscriptions', () => {
  it('shows a Player only their own, and cannot remove another Player’s', async () => {
    const ada = await newPlayer('Ada');
    const bo = await newPlayer('Bo');
    const adas = await subscribe(ada);
    expect((await ada.service.listPushSubscriptions()).map((s) => s.endpoint)).toEqual([
      adas.endpoint,
    ]);
    expect(await bo.service.listPushSubscriptions()).toEqual([]);

    await bo.service.removePushSubscription(adas.endpoint);
    expect(await ada.service.listPushSubscriptions()).toHaveLength(1);
  });

  it('moves a browser to whoever signs in on it, and refuses endpoints that are not https', async () => {
    const ada = await newPlayer('Ada');
    const bo = await newPlayer('Bo');
    const sub = await subscribe(ada);
    await bo.service.savePushSubscription(sub);
    expect(await ada.service.listPushSubscriptions()).toEqual([]);
    expect(await bo.service.listPushSubscriptions()).toHaveLength(1);
    await expect(
      bo.service.savePushSubscription({ ...sub, endpoint: 'http://internal.test/x' }),
    ).rejects.toThrow();
  });

  it('keeps the notification machinery out of Players’ reach', async () => {
    const ada = await newPlayer('Ada');
    await expect(ada.call('POST', 'rpc/notification_candidates', {})).rejects.toThrow(
      'No such function',
    );
    for (const table of ['push_deliveries', 'notifications_sent']) {
      await expect(ada.call('GET', `read/${table}`)).rejects.toThrow('Nothing to read');
    }
    // The public key only: the server keeps its private key.
    const { publicKey } = await ada.call<{ publicKey: string }>('GET', 'push-key');
    expect(Buffer.from(publicKey, 'base64url')).toHaveLength(65);
    const [stored] = await adminSql<{ value: string }>(
      `select value from public.server_secrets where name = 'vapid_private_key'`,
    );
    expect(JSON.stringify(await ada.call('GET', 'push-key'))).not.toContain(stored!.value);
  });
});
