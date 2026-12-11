import { beforeEach, describe, expect, it } from 'vitest';
import { adminSql, anonymousClient, inviteCode, newPlayer } from './support';

// Ada (Host) is England, Bo is France, Cy is Germany; the other Nations are in Civil Disorder.
async function startedGame() {
  const ada = await newPlayer('Ada');
  const bo = await newPlayer('Bo');
  const cy = await newPlayer('Cy');
  const dee = await newPlayer('Dee');
  const gameId = await ada.service.createGame('Talks', { nation_assignment: 'pick' });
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

const newest = async (p: T['ada'], gameId: string) =>
  (await p.service.listMessages(gameId)).reduce((seq, m) => Math.max(seq, m.seq), 0);

const bodies = async (p: T['ada'], gameId: string) =>
  (await p.service.listMessages(gameId)).map((m) => `${m.sender}: ${m.body}`);

describe('the public Channel', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('is made when the Game starts, with every Nation in it', async () => {
    const channels = await t.bo.service.listChannels(t.gameId);
    expect(channels).toHaveLength(1);
    expect(channels[0]).toMatchObject({ kind: 'public' });
    expect(channels[0]?.nations).toHaveLength(7);
  });

  it('is readable by every Player in the Game, with the sender Nation and Phase on each message', async () => {
    const [channel] = await t.ada.service.listChannels(t.gameId);
    await t.ada.service.sendMessage(t.gameId, 'Hello all', { channel: channel!.id });
    for (const p of [t.ada, t.bo, t.cy]) {
      const [m] = await p.service.listMessages(t.gameId);
      expect(m).toMatchObject({
        sender: 'england',
        body: 'Hello all',
        phase_id: t.phaseId,
        channel_id: channel!.id,
      });
    }
  });
});

describe('private Channels', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('are made by the first message and read only by the two Nations’ Players', async () => {
    expect(await t.ada.service.listChannels(t.gameId)).toHaveLength(1);
    const channel = await t.ada.service.sendMessage(t.gameId, 'Pact?', { nation: 'france' });
    await t.bo.service.sendMessage(t.gameId, 'Yes', { channel });
    // A second message to the same Nation uses the same Channel, whoever starts it.
    expect(await t.bo.service.sendMessage(t.gameId, 'Again', { nation: 'england' })).toBe(channel);

    for (const p of [t.ada, t.bo]) {
      expect(await bodies(p, t.gameId)).toEqual(['england: Pact?', 'france: Yes', 'france: Again']);
      const channels = await p.service.listChannels(t.gameId);
      expect(channels.find((c) => c.id === channel)).toMatchObject({
        kind: 'private',
        nations: ['england', 'france'],
      });
    }
    // Germany is in the Game but not in the Channel; an outsider is not in the Game.
    expect(await t.cy.service.listMessages(t.gameId)).toEqual([]);
    expect(await t.cy.service.listChannels(t.gameId)).toHaveLength(1);
    expect(await t.dee.service.listMessages(t.gameId)).toEqual([]);
    expect(await t.dee.service.listChannels(t.gameId)).toEqual([]);
    await expect(t.cy.service.sendMessage(t.gameId, 'Let me in', { channel })).rejects.toThrow(
      /not in that Channel/,
    );
  });

  it('can be polled for only what came after the last message seen', async () => {
    await t.ada.service.sendMessage(t.gameId, 'one', { nation: 'france' });
    const first = await t.bo.service.listMessages(t.gameId);
    await t.ada.service.sendMessage(t.gameId, 'two', { nation: 'france' });
    const later = await t.bo.service.listMessages(t.gameId, first[0]!.seq);
    expect(later.map((m) => m.body)).toEqual(['two']);
    expect(await t.bo.service.listMessages(t.gameId, later[0]!.seq)).toEqual([]);
  });

  it('go to the Nation, so a new Player gains the history and the old one loses it', async () => {
    const channel = await t.ada.service.sendMessage(t.gameId, 'Before', { nation: 'france' });
    const code = await t.ada.service.reassignNation(t.gameId, 'france');
    expect(await t.bo.service.listMessages(t.gameId)).toEqual([]);
    expect(await t.bo.service.listChannels(t.gameId)).toEqual([]);
    await expect(t.bo.service.sendMessage(t.gameId, 'Still here', { channel })).rejects.toThrow(
      /not in that Game/,
    );

    await t.dee.service.joinGame(code);
    expect(await bodies(t.dee, t.gameId)).toEqual(['england: Before']);
    await t.dee.service.sendMessage(t.gameId, 'New here', { channel });
    expect(await bodies(t.ada, t.gameId)).toEqual(['england: Before', 'france: New here']);
    expect(await t.bo.service.listMessages(t.gameId)).toEqual([]);
  });
});

describe('sending', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('records the Phase the message was sent in', async () => {
    await t.ada.service.sendMessage(t.gameId, 'Early', { nation: 'france' });
    await adminSql(
      `insert into public.phases (game_id, year, season, kind, deadline, state_before)
       select game_id, 1901, 'autumn', 'orders', now() + interval '1 day', state_before
       from public.phases where id = '${t.phaseId}'`,
    );
    const next = (
      await adminSql<{ id: string }>(
        `select id from public.phases where game_id = '${t.gameId}' and id <> '${t.phaseId}'`,
      )
    )[0]!.id;
    await adminSql(`update public.games set current_phase_id = '${next}' where id = '${t.gameId}'`);
    await t.ada.service.sendMessage(t.gameId, 'Later', { nation: 'france' });
    const messages = await t.bo.service.listMessages(t.gameId);
    expect(messages.map((m) => m.phase_id)).toEqual([t.phaseId, next]);
  });

  it('is plain text with a limit of 2000 characters, and not empty', async () => {
    const ok = 'x'.repeat(2000);
    await t.ada.service.sendMessage(t.gameId, ok, { nation: 'france' });
    expect((await t.bo.service.listMessages(t.gameId))[0]?.body).toBe(ok);
    await expect(
      t.ada.service.sendMessage(t.gameId, ok + 'x', { nation: 'france' }),
    ).rejects.toThrow(/2000 characters/);
    await expect(t.ada.service.sendMessage(t.gameId, '   ', { nation: 'france' })).rejects.toThrow(
      /Write something/,
    );
  });

  it('is refused for outsiders, yourself, unknown Nations and signed-out callers', async () => {
    await expect(t.dee.service.sendMessage(t.gameId, 'Hi', { nation: 'france' })).rejects.toThrow(
      /not in that Game/,
    );
    await expect(t.ada.service.sendMessage(t.gameId, 'Hi', { nation: 'england' })).rejects.toThrow(
      /yourself/,
    );
    await expect(t.ada.service.sendMessage(t.gameId, 'Hi', { nation: 'narnia' })).rejects.toThrow(
      /no such Nation/,
    );
    await expect(
      anonymousClient()('POST', 'rpc/send_message', {
        p_game: t.gameId,
        p_body: 'x',
        p_to: 'france',
      }),
    ).rejects.toThrow('Not signed in');
  });

  it('cannot be forged by writing the tables directly', async () => {
    const [channel] = await t.ada.service.listChannels(t.gameId);
    await expect(t.ada.call('POST', 'rpc/messages', { p_channel: channel!.id })).rejects.toThrow(
      'No such function',
    );
    await expect(t.ada.call('GET', 'read/messages')).rejects.toThrow('Nothing to read');
  });

  it('stops when the Game ends, but the Channels stay readable', async () => {
    const [channel] = await t.ada.service.listChannels(t.gameId);
    await t.ada.service.sendMessage(t.gameId, 'Last words', { channel: channel!.id });
    await t.ada.service.voteDraw(t.gameId, true);
    await t.bo.service.voteDraw(t.gameId, true);
    await t.cy.service.voteDraw(t.gameId, true);
    expect((await t.ada.service.getGame(t.gameId))?.status).toBe('finished');
    await expect(
      t.bo.service.sendMessage(t.gameId, 'More', { channel: channel!.id }),
    ).rejects.toThrow(/not in play/);
    expect(await bodies(t.bo, t.gameId)).toEqual(['england: Last words']);
    expect(await t.bo.service.listChannels(t.gameId)).toHaveLength(1);
  });
});

describe('group Channels', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  it('are made by any Nation with a fixed set of Nations, read only by their Players', async () => {
    const channel = await t.ada.service.createGroupChannel(
      t.gameId,
      ['france', 'germany'],
      'Triple',
    );
    await t.ada.service.sendMessage(t.gameId, 'Welcome', { channel });
    await t.cy.service.sendMessage(t.gameId, 'Hi', { channel });

    for (const p of [t.ada, t.bo, t.cy]) {
      expect(await bodies(p, t.gameId)).toEqual(['england: Welcome', 'germany: Hi']);
      const found = (await p.service.listChannels(t.gameId)).find((c) => c.id === channel);
      expect(found).toMatchObject({
        kind: 'group',
        name: 'Triple',
        nations: ['england', 'france', 'germany'],
      });
    }
    // Dee is not in the Game; a Player who is not a member cannot read or write it.
    expect(await t.dee.service.listMessages(t.gameId)).toEqual([]);
    expect(await t.dee.service.listChannels(t.gameId)).toEqual([]);
    await expect(t.dee.service.sendMessage(t.gameId, 'Hi', { channel })).rejects.toThrow(
      /not in that Game/,
    );
  });

  it('keep outsiders out, even Players in the same Game', async () => {
    const channel = await t.ada.service.createGroupChannel(t.gameId, ['france', 'italy']);
    await t.ada.service.sendMessage(t.gameId, 'Secret', { channel });
    expect(await t.cy.service.listMessages(t.gameId)).toEqual([]);
    expect((await t.cy.service.listChannels(t.gameId)).map((c) => c.kind)).toEqual(['public']);
    await expect(t.cy.service.sendMessage(t.gameId, 'Let me in', { channel })).rejects.toThrow(
      /not in that Channel/,
    );
    await expect(t.cy.service.markChannelRead(channel, 1)).rejects.toThrow(/not in that Channel/);
  });

  it('need the creator plus at least two other Nations of the Game, and a Game in play', async () => {
    const make = (nations: string[]) => t.ada.service.createGroupChannel(t.gameId, nations);
    await expect(make(['france'])).rejects.toThrow(/at least two other Nations/);
    await expect(make(['france', 'france'])).rejects.toThrow(/at least two other Nations/);
    await expect(make(['france', 'england'])).rejects.toThrow(/at least two other Nations/);
    await expect(make(['france', 'narnia'])).rejects.toThrow(/no such Nation/);
    await expect(t.dee.service.createGroupChannel(t.gameId, ['france', 'germany'])).rejects.toThrow(
      /not in that Game/,
    );
    // Naming is optional but limited.
    await expect(
      t.ada.service.createGroupChannel(t.gameId, ['france', 'germany'], 'x'.repeat(61)),
    ).rejects.toThrow(/at most 60 characters/);
    await t.ada.service.voteDraw(t.gameId, true);
    await t.bo.service.voteDraw(t.gameId, true);
    await t.cy.service.voteDraw(t.gameId, true);
    await expect(make(['france', 'germany'])).rejects.toThrow(/not in play/);
  });

  it('go to the Nation: the Player who takes over reads the history', async () => {
    const channel = await t.ada.service.createGroupChannel(t.gameId, ['france', 'germany']);
    await t.ada.service.sendMessage(t.gameId, 'Before', { channel });
    const code = await t.ada.service.reassignNation(t.gameId, 'germany');
    expect(await t.cy.service.listMessages(t.gameId)).toEqual([]);
    await t.dee.service.joinGame(code);
    expect(await bodies(t.dee, t.gameId)).toEqual(['england: Before']);
  });
});

describe('unread counts', () => {
  let t: T;
  beforeEach(async () => {
    t = await startedGame();
  });

  const counts = async (p: T['ada'], gameId: string) =>
    Object.fromEntries((await p.service.unreadCounts(gameId)).map((r) => [r.channel_id, r.unread]));

  it('count the messages from others in each Channel and clear when it is read', async () => {
    const [pub] = await t.ada.service.listChannels(t.gameId);
    const priv = await t.ada.service.sendMessage(t.gameId, 'Psst', { nation: 'france' });
    const group = await t.ada.service.createGroupChannel(t.gameId, ['france', 'germany']);
    await t.ada.service.sendMessage(t.gameId, 'One', { channel: pub!.id });
    await t.ada.service.sendMessage(t.gameId, 'Two', { channel: group });
    await t.ada.service.sendMessage(t.gameId, 'Three', { channel: group });

    // Your own messages are not unread for you.
    expect(await counts(t.ada, t.gameId)).toEqual({});
    expect(await counts(t.bo, t.gameId)).toEqual({ [pub!.id]: 1, [priv]: 1, [group]: 2 });
    expect(await counts(t.cy, t.gameId)).toEqual({ [pub!.id]: 1, [group]: 2 });

    await t.bo.service.markChannelRead(group, await newest(t.bo, t.gameId));
    expect(await counts(t.bo, t.gameId)).toEqual({ [pub!.id]: 1, [priv]: 1 });
    // Reading is per Nation: Germany still has them.
    expect((await counts(t.cy, t.gameId))[group]).toBe(2);

    // A new message after reading counts again; reading never goes backwards.
    await t.cy.service.sendMessage(t.gameId, 'Four', { channel: group });
    expect((await counts(t.bo, t.gameId))[group]).toBe(1);
    await t.bo.service.markChannelRead(group, await newest(t.bo, t.gameId));
    expect((await counts(t.bo, t.gameId))[group]).toBeUndefined();
  });

  it('are only cleared up to the message the Player has been shown', async () => {
    const [pub] = await t.ada.service.listChannels(t.gameId);
    await t.ada.service.sendMessage(t.gameId, 'One', { channel: pub!.id });
    const shown = await newest(t.bo, t.gameId);
    await t.ada.service.sendMessage(t.gameId, 'Two', { channel: pub!.id });
    await t.bo.service.markChannelRead(pub!.id, shown);
    expect((await counts(t.bo, t.gameId))[pub!.id]).toBe(1);
    // Past the newest message counts as the newest; going back changes nothing.
    await t.bo.service.markChannelRead(pub!.id, 0);
    expect((await counts(t.bo, t.gameId))[pub!.id]).toBe(1);
    await t.bo.service.markChannelRead(pub!.id, shown + 1000);
    expect(await counts(t.bo, t.gameId)).toEqual({});
  });

  it('follow the Nation to its next Player', async () => {
    await t.ada.service.sendMessage(t.gameId, 'Old news', { nation: 'france' });
    const code = await t.ada.service.reassignNation(t.gameId, 'france');
    await t.dee.service.joinGame(code);
    expect(Object.values(await counts(t.dee, t.gameId))).toEqual([1]);
    await t.dee.service.markChannelRead(
      (await t.dee.service.listChannels(t.gameId))[1]!.id,
      await newest(t.dee, t.gameId),
    );
    expect(await counts(t.dee, t.gameId)).toEqual({});
  });

  it('add up per Game for the Games list', async () => {
    const other = await t.ada.service.createGame('Quiet', { nation_assignment: 'pick' });
    const [pub] = await t.ada.service.listChannels(t.gameId);
    await t.ada.service.sendMessage(t.gameId, 'One', { channel: pub!.id });
    await t.ada.service.sendMessage(t.gameId, 'Two', { nation: 'france' });
    expect(await t.bo.service.gameUnread()).toEqual([{ game_id: t.gameId, unread: 2 }]);
    expect(await t.ada.service.gameUnread()).toEqual([]);
    expect(other).toBeTruthy();
    await t.bo.service.markChannelRead(pub!.id, await newest(t.bo, t.gameId));
    expect(await t.bo.service.gameUnread()).toEqual([{ game_id: t.gameId, unread: 1 }]);
  });
});
