import { beforeAll, describe, expect, it } from 'vitest';
import { adminSql, anonymousClient, inviteCode, newPlayer } from './support';
import type { TestPlayer } from './support';

// Row-level security, tested by acting as different users through the same API the browser uses.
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
    for (const read of ['games', 'seats', 'phases', 'members', 'profiles', 'channels']) {
      await expect(anon('GET', `read/${read}?id=${gameId}`), read).rejects.toThrow('Not signed in');
    }
    await expect(anon('POST', 'rpc/create_game', { p_name: 'x', p_settings: {} })).rejects.toThrow(
      'Not signed in',
    );
  });

  it('only people who share a Game see each other’s profiles', async () => {
    const seenByMember = await member.service.listProfiles();
    expect(seenByMember.map((p) => p.display_name).sort()).toEqual(['Host', 'Member']);
    const seenByOutsider = await outsider.service.listProfiles();
    expect(seenByOutsider.map((p) => p.display_name)).toEqual(['Outsider']);
  });

  it('nobody can write the tables or call the server-only functions, not even the Host', async () => {
    for (const p of [host, member, outsider]) {
      for (const fn of ['save_orders', 'resolve_phase', 'candidate_phases', 'is_game_member']) {
        await expect(p.call('POST', `rpc/${fn}`, {}), fn).rejects.toThrow('No such function');
      }
      await expect(p.call('GET', 'read/accounts')).rejects.toThrow('Nothing to read');
      await expect(p.call('POST', 'rpc/create_game', { 'p_name) --': 'x' })).rejects.toThrow(
        'Bad argument',
      );
    }
    expect((await host.service.getGame(gameId))?.name).toBe('Private');
    expect(await host.service.listSeats(gameId)).toHaveLength(7);
    expect(await host.service.listPhases(gameId)).toHaveLength(1);
  });

  it('a non-member cannot start or claim in someone else’s Game', async () => {
    await expect(outsider.service.startGame(gameId)).rejects.toThrow('not in that Game');
  });
});

describe('row-level security', () => {
  it('is on for every table in the public schema', async () => {
    const open = await adminSql<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
         and c.relname <> 'accords_migrations'`,
    );
    expect(open).toEqual([]);
  });
});
