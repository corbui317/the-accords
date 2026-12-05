import type { SupabaseClient } from '@supabase/supabase-js';

// The game service as the browser (and the tests) see it. Every state change is one Postgres
// function in supabase/migrations; this file is the typed doorway. Add one method per function.

export type NationAssignment = 'random' | 'pick';

export type GameSettings = {
  map_id?: string;
  nation_assignment?: NationAssignment;
  orders_minutes?: number;
  retreats_minutes?: number;
  adjustments_minutes?: number;
  computer_nations?: string[];
};

export type GamePreview = {
  game_id: string;
  name: string;
  host_name: string;
  status: 'lobby' | 'active' | 'finished';
  nation_assignment: NationAssignment;
  player_seats: number;
  members: number;
  is_member: boolean;
};

export type GameRow = {
  id: string;
  host_id: string;
  name: string;
  map_id: string;
  status: 'lobby' | 'active' | 'finished';
  nation_assignment: NationAssignment;
  orders_minutes: number;
  retreats_minutes: number;
  adjustments_minutes: number;
  paused: boolean;
  invite_code: string;
  current_phase_id: string | null;
  created_at: string;
};

export type SeatRow = {
  id: string;
  game_id: string;
  nation: string;
  kind: 'player' | 'computer';
  user_id: string | null;
  missed_count: number;
};

export type MemberRow = {
  game_id: string;
  user_id: string;
  profiles: { display_name: string } | null;
};

export type PhaseRow = {
  id: string;
  game_id: string;
  year: number;
  season: 'spring' | 'autumn';
  kind: 'orders' | 'retreats' | 'adjustments';
  deadline: string;
  state_before: unknown;
  results: unknown;
  resolved_at: string | null;
};

async function rpc<T>(client: SupabaseClient, name: string, args: object): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(error.message);
  return data as T;
}

async function rows<T>(
  query: PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data ?? [];
}

export function gameService(client: SupabaseClient) {
  return {
    // Operations
    createGame: (name: string, settings: GameSettings = {}) =>
      rpc<string>(client, 'create_game', { p_name: name, p_settings: settings }),
    previewInvite: async (code: string) =>
      (await rpc<GamePreview[]>(client, 'game_preview', { p_code: code }))[0] ?? null,
    joinGame: (code: string) => rpc<string>(client, 'join_game', { p_code: code }),
    claimNation: (gameId: string, nation: string) =>
      rpc<null>(client, 'claim_nation', { p_game: gameId, p_nation: nation }),
    startGame: (gameId: string) => rpc<string>(client, 'start_game', { p_game: gameId }),

    // What the signed-in Player may read (row-level security decides)
    listGames: () =>
      rows<GameRow>(client.from('games').select('*').order('created_at', { ascending: false })),
    getGame: async (gameId: string) =>
      (await rows<GameRow>(client.from('games').select('*').eq('id', gameId)))[0] ?? null,
    listSeats: (gameId: string) =>
      rows<SeatRow>(client.from('seats').select('*').eq('game_id', gameId).order('nation')),
    listMembers: (gameId: string) =>
      rows<MemberRow>(
        client.from('game_members').select('*, profiles(display_name)').eq('game_id', gameId),
      ),
    listPhases: (gameId: string) =>
      rows<PhaseRow>(
        client
          .from('phases')
          .select('*')
          .eq('game_id', gameId)
          .order('deadline', { ascending: true }),
      ),
  };
}

export type GameService = ReturnType<typeof gameService>;
