import type { Order } from '@accords/engine';
import type {
  FunctionArgs,
  FunctionName,
  FunctionResult,
  GameSettings,
  ReadName,
  ReadRow,
  PushSub,
} from '@accords/api';
import type { Api } from './api';

// The game service as the browser (and the tests) see it. Every state change is one Postgres
// function in apps/server/migrations, called as the signed-in Player through the app server;
// the list of operations, with their types, is packages/api. This file names each one.

export type {
  ChannelRow,
  DrawVote,
  GamePreview,
  GameRow,
  GameSettings,
  GameView,
  MemberRow,
  MessageRow,
  NationAssignment,
  OrdersRow,
  PhaseRow,
  PushSub,
  SeatInvite,
  SeatRow,
  Submission,
} from '@accords/api';

export function gameService(call: Api) {
  const rpc = <N extends FunctionName>(name: N, args: FunctionArgs<N>) =>
    call<FunctionResult<N>>('POST', `rpc/${name}`, args);
  const read = <N extends ReadName>(name: N, id?: string) =>
    call<ReadRow<N>[]>(
      'GET',
      `read/${name}${id === undefined ? '' : `?id=${encodeURIComponent(id)}`}`,
    );
  return {
    // Operations
    createGame: (name: string, settings: GameSettings = {}) =>
      rpc('create_game', { p_name: name, p_settings: settings }),
    previewInvite: async (code: string) => (await rpc('game_preview', { p_code: code }))[0] ?? null,
    joinGame: (code: string) => rpc('join_game', { p_code: code }),
    claimNation: (gameId: string, nation: string) =>
      rpc('claim_nation', { p_game: gameId, p_nation: nation }),
    startGame: (gameId: string) => rpc('start_game', { p_game: gameId }),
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
      rpc('set_submitted', { p_phase: phaseId, p_submitted: submitted }),
    phaseSubmissions: (phaseId: string) => rpc('phase_submissions', { p_phase: phaseId }),

    // Host tools (the database refuses anyone else)
    setPaused: (gameId: string, paused: boolean) =>
      rpc('set_paused', { p_game: gameId, p_paused: paused }),
    extendDeadline: (gameId: string, minutes: number) =>
      rpc('extend_deadline', { p_game: gameId, p_minutes: minutes }),
    // Takes the Nation from its Player and returns the invite code for the next one.
    reassignNation: (gameId: string, nation: string) =>
      rpc('reassign_nation', { p_game: gameId, p_nation: nation }),
    handToComputer: (gameId: string, nation: string) =>
      rpc('hand_to_computer', { p_game: gameId, p_nation: nation }),
    // Takes a Computer's Nation and returns the invite code for its new Player.
    handToPlayer: (gameId: string, nation: string) =>
      rpc('hand_to_player', { p_game: gameId, p_nation: nation }),
    leaveInCivilDisorder: (gameId: string, nation: string) =>
      rpc('leave_in_civil_disorder', { p_game: gameId, p_nation: nation }),
    // Votes for a Draw in the open Phase. Returns true when this vote ended the Game.
    voteDraw: (gameId: string, agree: boolean) =>
      rpc('vote_draw', { p_game: gameId, p_agree: agree }),
    // Notifications: on and off for this device (the browser's push subscription).
    savePushSubscription: (sub: PushSub) =>
      rpc('save_push_subscription', {
        p_endpoint: sub.endpoint,
        p_p256dh: sub.p256dh,
        p_auth: sub.auth,
      }),
    removePushSubscription: (endpoint: string) =>
      rpc('remove_push_subscription', { p_endpoint: endpoint }),
    // Writes to one of your Channels, or to the private Channel with another Nation (the first
    // message makes it). Returns the Channel.
    sendMessage: (gameId: string, body: string, to: { channel: string } | { nation: string }) =>
      rpc('send_message', {
        p_game: gameId,
        p_body: body,
        ...('channel' in to ? { p_channel: to.channel } : { p_to: to.nation }),
      }),
    // The messages you can read in a Game after a seq (0 for all), oldest first.
    listMessages: (gameId: string, after = 0) =>
      rpc('channel_messages', { p_game: gameId, p_after: after }),
    // A group Channel with you and at least two other Nations; the members never change.
    createGroupChannel: (gameId: string, nations: string[], name?: string) =>
      rpc('create_group_channel', { p_game: gameId, p_nations: nations, p_name: name }),
    // Marks a Channel read (up to now) for your Seat.
    markChannelRead: (channelId: string, upto: number) =>
      rpc('mark_channel_read', { p_channel: channelId, p_upto: upto }),
    // Unread messages per Channel in a Game, and per Game; none left out.
    unreadCounts: (gameId: string) => rpc('channel_unread', { p_game: gameId }),
    gameUnread: () => rpc('game_unread', {}),
    // Mutes or unmutes a Channel for your Seat (no push; unread still counts).
    setChannelMuted: (channelId: string, muted: boolean) =>
      rpc('set_channel_muted', { p_channel: channelId, p_muted: muted }),
    mutedChannels: (gameId: string) => rpc('muted_channels', { p_game: gameId }),
    // The Channels your Seat's Nation is in.
    listChannels: (gameId: string) => read('channels', gameId),
    // Invite codes of Nations waiting for a new Player; empty for anyone but the Host.
    seatInvites: (gameId: string) => rpc('seat_invites', { p_game: gameId }),

    // The whole Game screen in one call; null if the Game is not one of yours.
    gameView: (gameId: string) => rpc('game_view', { p_game: gameId }),
    // The results of a resolved Phase (read when history opens it).
    phaseResults: async (phaseId: string) => (await read('phase_results', phaseId))[0]?.results,

    // What the signed-in Player may read (row-level security decides)
    listGames: () => read('games'),
    getGame: async (gameId: string) => (await read('game', gameId))[0] ?? null,
    listSeats: (gameId: string) => read('seats', gameId),
    listMembers: (gameId: string) => read('members', gameId),
    // Your own Orders for an unresolved Phase; everyone's once the Phase is resolved.
    listOrders: (phaseId: string) => read('orders', phaseId),
    listDrawVotes: (phaseId: string) => read('draw_votes', phaseId),
    // Your own subscriptions only (other Players' are never readable).
    listPushSubscriptions: () => read('push_subscriptions'),
    listPhases: (gameId: string) => read('phases', gameId),
    // Your own profile and those of people who share a Game with you.
    listProfiles: () => read('profiles'),
  };
}

export type GameService = ReturnType<typeof gameService>;
