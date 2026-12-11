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
