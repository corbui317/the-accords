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

  it('refuses addresses on the server’s own network', async () => {
    const ada = await newPlayer('Ada');
    const sub = await subscribe(ada);
    for (const endpoint of [
      'https://127.0.0.1/send',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.5/send',
      'https://100.64.0.9/send',
      'https://192.168.1.2:8443/send',
      'https://[::1]/send',
      'https://[::ffff:127.0.0.1]/send',
      'https://[::ffff:7f00:1]/send',
      'https://2130706433/send',
      'https://0x7f.1/send',
      'https://localhost/send',
      'https://metadata.google.internal/send',
    ]) {
      await expect(
        ada.service.savePushSubscription({ ...sub, endpoint }),
        endpoint,
      ).rejects.toThrow(/public internet|push address/);
    }
    await expect(
      ada.service.savePushSubscription({ ...sub, endpoint: 'https://a@b.test/x' }),
    ).rejects.toThrow(/push address/);
    expect(await ada.service.listPushSubscriptions()).toHaveLength(1);
  });

  it('keeps at most 20 subscriptions per Player', async () => {
    const ada = await newPlayer('Ada');
    const first = await subscribe(ada);
    for (let i = 1; i < 20; i++) {
      await ada.service.savePushSubscription({
        ...first,
        endpoint: `https://push.example.test/device-${i}-${Math.random().toString(36).slice(2)}`,
      });
    }
    expect(await ada.service.listPushSubscriptions()).toHaveLength(20);
    await expect(
      ada.service.savePushSubscription({ ...first, endpoint: 'https://push.example.test/21st' }),
    ).rejects.toThrow(/at most 20 devices/);
    // Saving a device that is already there again is not a 21st.
    await ada.service.savePushSubscription(first);
    expect(await ada.service.listPushSubscriptions()).toHaveLength(20);
    // Turning one off makes room.
    await ada.service.removePushSubscription(first.endpoint);
    await ada.service.savePushSubscription({
      ...first,
      endpoint: 'https://push.example.test/21st',
    });
    expect(await ada.service.listPushSubscriptions()).toHaveLength(20);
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

describe('telling Players about new messages', () => {
  const messageDeliveries = async (p: TestPlayer) =>
    (await deliveriesTo(p.id)).filter((d) => d.kind === 'message');
  const publicChannel = async (t: Awaited<ReturnType<typeof setup>>) =>
    (await t.ada.service.listChannels(t.gameId))[0]!.id;
  // Starts a Game and lets the new Phase notices go out first, so only message pushes follow.
  async function started(watching: string[]) {
    const t = await setup(watching);
    await waitFor('the new Phase notices', async () => (await kinds(t.bo)).length >= 1);
    await notifyNow();
    return { ...t, channel: await publicChannel(t) };
  }
  const forgetWindow = () =>
    adminSql(`update public.channel_notices set notified_at = now() - interval '6 minutes'`);

  it('names the Channel and the sender, and opens the Game', async () => {
    const t = await started(['bo']);
    await t.ada.service.sendMessage(t.gameId, 'Hello', { channel: t.channel });
    await waitFor('the push', async () => (await messageDeliveries(t.bo)).length === 1);
    expect((await messageDeliveries(t.bo))[0]).toMatchObject({
      status: 'fake',
      payload: {
        title: 'Notify night',
        body: 'England wrote in Everyone.',
        url: `/games/${t.gameId}`,
      },
    });
  });

  it('sends one push for two quick messages, and another after the window', async () => {
    const t = await started(['bo']);
    await t.ada.service.sendMessage(t.gameId, 'One', { channel: t.channel });
    await t.cy.service.sendMessage(t.gameId, 'Two', { channel: t.channel });
    await waitFor('the first push', async () => (await messageDeliveries(t.bo)).length === 1);
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(1);

    await forgetWindow();
    await t.ada.service.sendMessage(t.gameId, 'Three', { channel: t.channel });
    await waitFor('the second push', async () => (await messageDeliveries(t.bo)).length === 2);
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(2);
  });

  it('holds back messages sent inside the window until it ends, then sends one push', async () => {
    const t = await started(['bo']);
    await t.ada.service.sendMessage(t.gameId, 'One', { channel: t.channel });
    await waitFor('the first push', async () => (await messageDeliveries(t.bo)).length === 1);
    await t.ada.service.sendMessage(t.gameId, 'Two', { channel: t.channel });
    await t.cy.service.sendMessage(t.gameId, 'Three', { channel: t.channel });
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(1);
    await forgetWindow();
    await notifyNow();
    const pushes = await messageDeliveries(t.bo);
    expect(pushes).toHaveLength(2);
    expect(pushes[1]?.payload.body).toBe('2 new messages in Everyone.');
  });

  it('does not tell the sender, a Seat that already read it, or a Player outside the Channel', async () => {
    const t = await started(['ada', 'bo', 'cy']);
    await t.ada.service.sendMessage(t.gameId, 'Psst', { nation: 'france' });
    await waitFor('the push to Bo', async () => (await messageDeliveries(t.bo)).length === 1);
    await notifyNow();
    expect(await messageDeliveries(t.ada)).toHaveLength(0);
    expect(await messageDeliveries(t.cy)).toHaveLength(0);
    expect((await messageDeliveries(t.bo))[0]?.payload.body).toBe(
      'England wrote in Private with England.',
    );
  });

  it('does not tell a Seat what it read while the window was closed', async () => {
    const t = await started(['bo']);
    await t.ada.service.sendMessage(t.gameId, 'One', { channel: t.channel });
    await waitFor('the first push', async () => (await messageDeliveries(t.bo)).length === 1);
    await t.ada.service.sendMessage(t.gameId, 'Two', { channel: t.channel });
    await t.bo.service.markChannelRead(
      t.channel,
      (await t.bo.service.listMessages(t.gameId)).reduce((seq, m) => Math.max(seq, m.seq), 0),
    );
    await adminSql(`update public.channel_notices set notified_at = now() - interval '6 minutes'`);
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(1);
  });

  it('sends nothing for a muted Channel, which still counts unread, and tells again once unmuted', async () => {
    const t = await started(['bo']);
    await t.bo.service.setChannelMuted(t.channel, true);
    expect(await t.bo.service.mutedChannels(t.gameId)).toEqual([t.channel]);
    await t.ada.service.sendMessage(t.gameId, 'Hello', { channel: t.channel });
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(0);
    expect(await t.bo.service.unreadCounts(t.gameId)).toEqual([
      { channel_id: t.channel, unread: 1 },
    ]);

    await t.bo.service.setChannelMuted(t.channel, false);
    expect(await t.bo.service.mutedChannels(t.gameId)).toEqual([]);
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(0);
    await t.ada.service.sendMessage(t.gameId, 'Again', { channel: t.channel });
    await waitFor('the push', async () => (await messageDeliveries(t.bo)).length === 1);
  });

  it('cannot mute a Channel the Player is not in', async () => {
    const t = await started(['bo']);
    const dee = await newPlayer('Dee');
    await expect(dee.service.setChannelMuted(t.channel, true)).rejects.toThrow(
      /not in that Channel/,
    );
  });

  it('tells nobody for a Seat without a Player', async () => {
    const t = await started(['bo']);
    await t.ada.service.leaveInCivilDisorder(t.gameId, 'france');
    await t.ada.service.sendMessage(t.gameId, 'Anyone?', { channel: t.channel });
    await notifyNow();
    expect(await messageDeliveries(t.bo)).toHaveLength(0);
  });
});
