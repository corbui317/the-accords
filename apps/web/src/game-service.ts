import type { Order } from '@accords/engine';
import type { Api } from './api';

// The game service as the browser (and the tests) see it. Every state change is one Postgres
// function in apps/server/migrations, called as the signed-in Player through the app server
// (apps/server/src/game.ts, which lists the functions and reads a Player may use); this file is
// the typed doorway. Add one method per function.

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
  map_id: string;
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

export function gameService(call: Api) {
  const rpc = <T>(name: string, args: object) => call<T>('POST', `rpc/${name}`, args);
  const read = <T>(name: string, id?: string) =>
    call<T[]>('GET', `read/${name}${id === undefined ? '' : `?id=${encodeURIComponent(id)}`}`);
  return {
    // Operations
    createGame: (name: string, settings: GameSettings = {}) =>
      rpc<string>('create_game', { p_name: name, p_settings: settings }),
    previewInvite: async (code: string) =>
      (await rpc<GamePreview[]>('game_preview', { p_code: code }))[0] ?? null,
    joinGame: (code: string) => rpc<string>('join_game', { p_code: code }),
    claimNation: (gameId: string, nation: string) =>
      rpc<null>('claim_nation', { p_game: gameId, p_nation: nation }),
    startGame: (gameId: string) => rpc<string>('start_game', { p_game: gameId }),
    // Orders are checked against the rules engine by the app server before they are stored.
    saveOrders: async (phaseId: string, orders: Order[], submitted = false) =>
      (
        await call<{ orders: Order[] }>('POST', 'orders', {
          phase_id: phaseId,
          orders,
          submitted,
        })
      ).orders,
    setSubmitted: (phaseId: string, submitted: boolean) =>
      rpc<null>('set_submitted', { p_phase: phaseId, p_submitted: submitted }),
    phaseSubmissions: (phaseId: string) =>
      rpc<Submission[]>('phase_submissions', { p_phase: phaseId }),

    // Host tools (the database refuses anyone else)
    setPaused: (gameId: string, paused: boolean) =>
      rpc<null>('set_paused', { p_game: gameId, p_paused: paused }),
    extendDeadline: (gameId: string, minutes: number) =>
      rpc<string>('extend_deadline', { p_game: gameId, p_minutes: minutes }),
    // Takes the Nation from its Player and returns the invite code for the next one.
    reassignNation: (gameId: string, nation: string) =>
      rpc<string>('reassign_nation', { p_game: gameId, p_nation: nation }),
    leaveInCivilDisorder: (gameId: string, nation: string) =>
      rpc<null>('leave_in_civil_disorder', { p_game: gameId, p_nation: nation }),
    // Votes for a Draw in the open Phase. Returns true when this vote ended the Game.
    voteDraw: (gameId: string, agree: boolean) =>
      rpc<boolean>('vote_draw', { p_game: gameId, p_agree: agree }),
    // Notifications: on and off for this device (the browser's push subscription).
    savePushSubscription: (sub: PushSub) =>
      rpc<null>('save_push_subscription', {
        p_endpoint: sub.endpoint,
        p_p256dh: sub.p256dh,
        p_auth: sub.auth,
      }),
    removePushSubscription: (endpoint: string) =>
      rpc<null>('remove_push_subscription', { p_endpoint: endpoint }),
    // Invite codes of Nations waiting for a new Player; empty for anyone but the Host.
    seatInvites: (gameId: string) => rpc<SeatInvite[]>('seat_invites', { p_game: gameId }),

    // What the signed-in Player may read (row-level security decides)
    listGames: () => read<GameRow>('games'),
    getGame: async (gameId: string) => (await read<GameRow>('game', gameId))[0] ?? null,
    listSeats: (gameId: string) => read<SeatRow>('seats', gameId),
    listMembers: (gameId: string) => read<MemberRow>('members', gameId),
    // Your own Orders for an unresolved Phase; everyone's once the Phase is resolved.
    listOrders: (phaseId: string) => read<OrdersRow>('orders', phaseId),
    listDrawVotes: (phaseId: string) => read<DrawVote>('draw_votes', phaseId),
    // Your own subscriptions only (other Players' are never readable).
    listPushSubscriptions: () => read<PushSub & { user_id: string }>('push_subscriptions'),
    listPhases: (gameId: string) => read<PhaseRow>('phases', gameId),
    // Your own profile and those of people who share a Game with you.
    listProfiles: () => read<{ id: string; display_name: string }>('profiles'),
  };
}

export type GameService = ReturnType<typeof gameService>;
