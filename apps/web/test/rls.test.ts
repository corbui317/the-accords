import { beforeAll, describe, expect, it } from 'vitest';
import { anonymousClient, inviteCode, newPlayer } from './support';
import type { TestPlayer } from './support';

// Row-level security, tested by acting as different users with the same client the browser has.
describe('who can read what', () => {
  let host: TestPlayer;
  let member: TestPlayer;
  let outsider: TestPlayer;
  let gameId: string;

  beforeAll(async () => {
    host = await newPlayer('Host');
    member = await newPlayer('Member');
    outsider = await newPlayer('Outsider');
    gameId = await host.service.createGame('Private');
    await member.service.joinGame(await inviteCode(host, gameId));
    await host.service.startGame(gameId);
  });

  it('members read the Game, its Seats, members and Phases', async () => {
    for (const p of [host, member]) {
      expect(await p.service.getGame(gameId)).not.toBeNull();
      expect(await p.service.listSeats(gameId)).toHaveLength(7);
      expect(await p.service.listMembers(gameId)).toHaveLength(2);
      expect(await p.service.listPhases(gameId)).toHaveLength(1);
    }
  });

  it('a non-member reads none of it', async () => {
    expect(await outsider.service.listGames()).toEqual([]);
    expect(await outsider.service.getGame(gameId)).toBeNull();
    expect(await outsider.service.listSeats(gameId)).toEqual([]);
    expect(await outsider.service.listMembers(gameId)).toEqual([]);
    expect(await outsider.service.listPhases(gameId)).toEqual([]);
  });

  it('a signed-out visitor reads none of it', async () => {
    const anon = anonymousClient();
    for (const table of ['games', 'seats', 'phases', 'game_members', 'map_starts', 'profiles']) {
      const { data } = await anon.from(table).select('*');
      expect(data ?? [], table).toEqual([]);
    }
    const { error } = await anon.rpc('create_game', { p_name: 'x', p_settings: {} });
    expect(error).not.toBeNull();
  });

  it('only people who share a Game see each other’s profiles', async () => {
    const { data: seenByMember } = await member.client.from('profiles').select('display_name');
    expect(seenByMember?.map((p) => p.display_name).sort()).toEqual(['Host', 'Member']);
    const { data: seenByOutsider } = await outsider.client.from('profiles').select('display_name');
    expect(seenByOutsider?.map((p) => p.display_name)).toEqual(['Outsider']);
  });

  it('nobody can write the tables directly, not even the Host', async () => {
    for (const p of [host, member, outsider]) {
      const update = await p.client
        .from('games')
        .update({ status: 'finished', name: 'hacked' })
        .eq('id', gameId)
        .select();
      expect(update.data ?? []).toEqual([]);
      const seat = await p.client
        .from('seats')
        .update({ user_id: p.id })
        .eq('game_id', gameId)
        .select();
      expect(seat.data ?? []).toEqual([]);
      const phase = await p.client.from('phases').delete().eq('game_id', gameId).select();
      expect(phase.data ?? []).toEqual([]);
      const insert = await p.client.from('game_members').insert({ game_id: gameId, user_id: p.id });
      expect(insert.error).not.toBeNull();
    }
    expect((await host.service.getGame(gameId))?.name).toBe('Private');
    expect(await host.service.listSeats(gameId)).toHaveLength(7);
    expect(await host.service.listPhases(gameId)).toHaveLength(1);
  });

  it('a non-member cannot start or claim in someone else’s Game', async () => {
    await expect(outsider.service.startGame(gameId)).rejects.toThrow('not in that Game');
  });
});
