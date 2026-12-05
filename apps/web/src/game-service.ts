import type { SupabaseClient } from '@supabase/supabase-js';
import type { Order } from '@accords/engine';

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
  // Set when the link hands over one Nation of a Game in play.
  seat_nation: string | null;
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
  paused_at: string | null;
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
  season: 'spring' | 'autumn' | 'winter';
  kind: 'orders' | 'retreats' | 'adjustments';
  deadline: string;
  state_before: unknown;
  results: unknown;
  resolved_at: string | null;
  created_at: string;
};

export type OrdersRow = {
  phase_id: string;
  seat_id: string;
  orders: Order[];
  submitted: boolean;
  updated_at: string;
};

export type SeatInvite = { nation: string; code: string };

export type DrawVote = { phase_id: string; seat_id: string; game_id: string; agree: boolean };

// A browser's Web Push subscription (what PushSubscription.toJSON() holds).
export type PushSub = { endpoint: string; p256dh: string; auth: string };

export type Submission = { seat_id: string; submitted: boolean };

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
    // Orders are checked against the rules engine by the save-orders Edge Function.
    saveOrders: async (phaseId: string, orders: Order[], submitted = false) => {
      const { data, error } = await client.functions.invoke<{ orders: Order[] }>('save-orders', {
        body: { phase_id: phaseId, orders, submitted },
      });
      if (error) {
        const res = (error as { context?: Response }).context;
        // The gateway checks the sign-in token before the function runs (verify_jwt, ADR 0008), so
        // an expired or missing token is a bare 401 here, not the function's own message.
        if (res?.status === 401) throw new Error('Sign in first');
        const body = await res?.json().catch(() => null);
        throw new Error((body as { error?: string } | null)?.error ?? error.message);
      }
      return data?.orders ?? [];
    },
    setSubmitted: (phaseId: string, submitted: boolean) =>
      rpc<null>(client, 'set_submitted', { p_phase: phaseId, p_submitted: submitted }),
    phaseSubmissions: (phaseId: string) =>
      rpc<Submission[]>(client, 'phase_submissions', { p_phase: phaseId }),

    // Host tools (the database refuses anyone else)
    setPaused: (gameId: string, paused: boolean) =>
      rpc<null>(client, 'set_paused', { p_game: gameId, p_paused: paused }),
    extendDeadline: (gameId: string, minutes: number) =>
      rpc<string>(client, 'extend_deadline', { p_game: gameId, p_minutes: minutes }),
    // Takes the Nation from its Player and returns the invite code for the next one.
    reassignNation: (gameId: string, nation: string) =>
      rpc<string>(client, 'reassign_nation', { p_game: gameId, p_nation: nation }),
    leaveInCivilDisorder: (gameId: string, nation: string) =>
      rpc<null>(client, 'leave_in_civil_disorder', { p_game: gameId, p_nation: nation }),
    // Votes for a Draw in the open Phase. Returns true when this vote ended the Game.
    voteDraw: (gameId: string, agree: boolean) =>
      rpc<boolean>(client, 'vote_draw', { p_game: gameId, p_agree: agree }),
    // Notifications: on and off for this device (the browser's push subscription).
    savePushSubscription: (sub: PushSub) =>
      rpc<null>(client, 'save_push_subscription', {
        p_endpoint: sub.endpoint,
        p_p256dh: sub.p256dh,
        p_auth: sub.auth,
      }),
    removePushSubscription: (endpoint: string) =>
      rpc<null>(client, 'remove_push_subscription', { p_endpoint: endpoint }),
    // Invite codes of Nations waiting for a new Player; empty for anyone but the Host.
    seatInvites: (gameId: string) => rpc<SeatInvite[]>(client, 'seat_invites', { p_game: gameId }),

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
    // Your own Orders for an unresolved Phase; everyone's once the Phase is resolved.
    listOrders: (phaseId: string) =>
      rows<OrdersRow>(client.from('orders').select('*').eq('phase_id', phaseId)),
    listDrawVotes: (phaseId: string) =>
      rows<DrawVote>(client.from('draw_votes').select('*').eq('phase_id', phaseId)),
    // Your own subscriptions only (other Players' are never readable).
    listPushSubscriptions: () =>
      rows<PushSub & { user_id: string }>(
        client.from('push_subscriptions').select('endpoint, p256dh, auth, user_id'),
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
