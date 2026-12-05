import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { europe } from '@accords/maps';
import { initialState } from '@accords/engine';
import { admin, inviteCode, newPlayer } from './support';

const nations = europe.nations.map((n) => n.id);

describe('creating a Game', () => {
  it('makes the Host a member with one Seat per Nation, in the lobby', async () => {
    const host = await newPlayer('Host');
    const id = await host.service.createGame('Friday game', { orders_minutes: 60 });

    const game = await host.service.getGame(id);
    expect(game).toMatchObject({
      name: 'Friday game',
      map_id: 'europe',
      status: 'lobby',
      nation_assignment: 'random',
      orders_minutes: 60,
      host_id: host.id,
      current_phase_id: null,
    });
    const seats = await host.service.listSeats(id);
    expect(seats.map((s) => s.nation).sort()).toEqual([...nations].sort());
    expect(seats.every((s) => s.kind === 'player' && s.user_id === null)).toBe(true);
    expect((await host.service.listMembers(id)).map((m) => m.user_id)).toEqual([host.id]);
    expect(await host.service.listGames()).toHaveLength(1);
  });

  it('marks the chosen Seats as Computers', async () => {
    const host = await newPlayer('Host');
    const id = await host.service.createGame('With bots', {
      computer_nations: ['russia', 'turkey'],
    });
    const seats = await host.service.listSeats(id);
    expect(
      seats
        .filter((s) => s.kind === 'computer')
        .map((s) => s.nation)
        .sort(),
    ).toEqual(['russia', 'turkey']);
  });

  it('rejects settings that make no sense', async () => {
    const host = await newPlayer('Host');
    await expect(host.service.createGame('x', { map_id: 'mars' })).rejects.toThrow('Unknown Map');
    await expect(host.service.createGame('x', { computer_nations: ['atlantis'] })).rejects.toThrow(
      'Computer Seats must be Nations',
    );
    await expect(host.service.createGame('x', { computer_nations: nations })).rejects.toThrow(
      'At least one Seat',
    );
    await expect(host.service.createGame('', {})).rejects.toThrow('needs a name');
    await expect(host.service.createGame('x', { orders_minutes: 1 })).rejects.toThrow();
    await expect(
      host.service.createGame('x', { nation_assignment: 'auction' as 'pick' }),
    ).rejects.toThrow('dealt at random or picked');
  });
});

describe('joining by invite', () => {
  it('lets a Player preview the link and join, and the Game then appears in their list', async () => {
    const host = await newPlayer('Host');
    const ada = await newPlayer('Ada');
    const id = await host.service.createGame('Join me');
    const code = await inviteCode(host, id);

    expect(await ada.service.listGames()).toEqual([]);
    expect(await ada.service.previewInvite(code)).toMatchObject({
      game_id: id,
      name: 'Join me',
      host_name: 'Host',
      is_member: false,
      members: 1,
      player_seats: 7,
    });

    expect(await ada.service.joinGame(code)).toBe(id);
    expect((await ada.service.listGames()).map((g) => g.id)).toEqual([id]);
    const members = await host.service.listMembers(id);
    expect(members.map((m) => m.profiles?.display_name).sort()).toEqual(['Ada', 'Host']);
  });

  it('is harmless to join twice and rejects bad links', async () => {
    const host = await newPlayer('Host');
    const ada = await newPlayer('Ada');
    const id = await host.service.createGame('Twice');
    const code = await inviteCode(host, id);
    await ada.service.joinGame(code);
    await ada.service.joinGame(code);
    expect(await host.service.listMembers(id)).toHaveLength(2);
    await expect(ada.service.joinGame('nonsense')).rejects.toThrow('not valid');
    expect(await ada.service.previewInvite('nonsense')).toBeNull();
  });

  it('turns people away when every Player Seat is taken', async () => {
    const host = await newPlayer('Host');
    const id = await host.service.createGame('Tiny', {
      computer_nations: ['england', 'france', 'germany', 'italy', 'austria', 'russia'],
    });
    const code = await inviteCode(host, id);
    await expect((await newPlayer('Late')).service.joinGame(code)).rejects.toThrow('full');
  });

  it('turns people away once the Game has started', async () => {
    const host = await newPlayer('Host');
    const id = await host.service.createGame('Started');
    const code = await inviteCode(host, id);
    await host.service.startGame(id);
    await expect((await newPlayer('Late')).service.joinGame(code)).rejects.toThrow(
      'already started',
    );
  });
});

describe('claiming a Nation in a pick Game', () => {
  async function pickGame() {
    const host = await newPlayer('Host');
    const ada = await newPlayer('Ada');
    const id = await host.service.createGame('Pick', { nation_assignment: 'pick' });
    await ada.service.joinGame(await inviteCode(host, id));
    return { host, ada, id };
  }

  it('gives a free Nation to the claimant and moves their claim when they change their mind', async () => {
    const { host, ada, id } = await pickGame();
    await ada.service.claimNation(id, 'turkey');
    let seats = await host.service.listSeats(id);
    expect(seats.find((s) => s.nation === 'turkey')?.user_id).toBe(ada.id);

    await ada.service.claimNation(id, 'france');
    seats = await host.service.listSeats(id);
    expect(seats.find((s) => s.nation === 'turkey')?.user_id).toBeNull();
    expect(seats.find((s) => s.nation === 'france')?.user_id).toBe(ada.id);
  });

  it('refuses a taken Nation, a Computer Seat, and Games that deal at random', async () => {
    const { host, ada, id } = await pickGame();
    await host.service.claimNation(id, 'england');
    await expect(ada.service.claimNation(id, 'england')).rejects.toThrow('already taken');
    await expect(ada.service.claimNation(id, 'narnia')).rejects.toThrow('no such Nation');

    const randomId = await host.service.createGame('Random');
    await expect(host.service.claimNation(randomId, 'england')).rejects.toThrow('dealt at random');

    const botId = await host.service.createGame('Bots', {
      nation_assignment: 'pick',
      computer_nations: ['russia'],
    });
    await expect(host.service.claimNation(botId, 'russia')).rejects.toThrow('a Computer');
  });

  it('keeps outsiders out', async () => {
    const { id } = await pickGame();
    const eve = await newPlayer('Eve');
    await expect(eve.service.claimNation(id, 'england')).rejects.toThrow('not in that Game');
  });
});

describe('starting a Game', () => {
  it('deals Nations at random, sends empty Seats into Civil Disorder, and stores the first Phase', async () => {
    const host = await newPlayer('Host');
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    const id = await host.service.createGame('Start', { orders_minutes: 90 });
    const code = await inviteCode(host, id);
    await ada.service.joinGame(code);
    await bob.service.joinGame(code);

    const before = Date.now();
    const phaseId = await host.service.startGame(id);

    const game = await ada.service.getGame(id);
    expect(game).toMatchObject({ status: 'active', current_phase_id: phaseId });

    const seats = await ada.service.listSeats(id);
    const held = seats.filter((s) => s.user_id !== null);
    expect(held.map((s) => s.user_id).sort()).toEqual([host.id, ada.id, bob.id].sort());
    const empty = seats.filter((s) => s.user_id === null).map((s) => s.nation);
    expect(empty).toHaveLength(4);

    const [phase] = await ada.service.listPhases(id);
    expect(phase).toMatchObject({
      id: phaseId,
      year: 1901,
      season: 'spring',
      kind: 'orders',
      results: null,
      resolved_at: null,
    });
    expect(phase?.state_before).toEqual({
      ...initialState(europe),
      civilDisorder: [...empty].sort(),
    });
    const deadline = new Date(phase!.deadline).getTime();
    expect(deadline).toBeGreaterThan(before + 89 * 60_000);
    expect(deadline).toBeLessThan(Date.now() + 91 * 60_000);
  });

  it('puts Computer Seats into Civil Disorder too', async () => {
    const host = await newPlayer('Host');
    const id = await host.service.createGame('Bots', { computer_nations: ['russia'] });
    await host.service.startGame(id);
    const [phase] = await host.service.listPhases(id);
    const state = phase?.state_before as { civilDisorder: string[] };
    expect(state.civilDisorder).toContain('russia');
    expect(state.civilDisorder).toHaveLength(6); // everyone but the Host's Seat
  });

  it('keeps claimed Nations in pick Games and deals the rest', async () => {
    const host = await newPlayer('Host');
    const ada = await newPlayer('Ada');
    const bob = await newPlayer('Bob');
    const id = await host.service.createGame('Pick', { nation_assignment: 'pick' });
    const code = await inviteCode(host, id);
    await ada.service.joinGame(code);
    await bob.service.joinGame(code);
    await ada.service.claimNation(id, 'turkey');
    await host.service.startGame(id);

    const seats = await host.service.listSeats(id);
    expect(seats.find((s) => s.nation === 'turkey')?.user_id).toBe(ada.id);
    expect(seats.filter((s) => s.user_id === bob.id)).toHaveLength(1);
    expect(seats.filter((s) => s.user_id === host.id)).toHaveLength(1);
  });

  it('is the Host only, and only once', async () => {
    const host = await newPlayer('Host');
    const ada = await newPlayer('Ada');
    const id = await host.service.createGame('Once');
    await ada.service.joinGame(await inviteCode(host, id));
    await expect(ada.service.startGame(id)).rejects.toThrow('Only the Host');
    await host.service.startGame(id);
    await expect(host.service.startGame(id)).rejects.toThrow('already started');
    expect(await host.service.listPhases(id)).toHaveLength(1);
  });
});

describe('sign-up with a long Google name (review)', () => {
  it('creates the account and trims the profile name to 40 characters', async () => {
    const created = await admin().auth.admin.createUser({
      email: `longname-${randomUUID()}@example.test`,
      email_confirm: true,
      user_metadata: { full_name: 'Alexandria '.repeat(6).trim() },
    });
    expect(created.error).toBeNull();
    const { data } = await admin()
      .from('profiles')
      .select('display_name')
      .eq('id', created.data.user!.id)
      .single();
    expect(data?.display_name).toBe('Alexandria '.repeat(6).trim().slice(0, 40));
  });
});
