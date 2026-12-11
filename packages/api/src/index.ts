import type { Order } from '@accords/engine';

// The Game operations: one list, read by the app server (what a Player may call or read) and by
// the browser's game service (its types). Each function is a Postgres function in
// apps/server/migrations; each read is a query whose rows row-level security filters. Adding
// an operation is its SQL function (or table) plus one entry here; test:db checks every entry
// against the database.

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

// Everything the Game screen shows, from one call. A past Phase has no results; phase_results
// reads them when the Player opens it in history.
export type GameView = {
  game: GameRow;
  seats: SeatRow[];
  members: MemberRow[];
  phase: PhaseRow | null;
  my_orders: OrdersRow | null;
  submissions: Submission[];
  draw_votes: DrawVote[];
  // The Host's only.
  invites: SeatInvite[];
  // Whether save_orders would accept Orders now.
  can_order: boolean;
  past_phases: Omit<PhaseRow, 'results'>[];
  // The results of the Phase before the current one.
  arrived_by: unknown;
} | null;

export type ChannelKind = 'public' | 'private' | 'group';

// A Channel with the Nations in it; a Player reads the Channels their Seat's Nation is in.
export type ChannelRow = {
  id: string;
  game_id: string;
  kind: ChannelKind;
  // Only group Channels have one, and not always.
  name: string | null;
  created_at: string;
  nations: string[];
};

export type MessageRow = {
  id: string;
  // Rises in the order messages were sent in the Game.
  seq: number;
  channel_id: string;
  game_id: string;
  sender: string;
  phase_id: string;
  body: string;
  created_at: string;
};

type Shape = 'rows' | 'value';
// The types ride along as an optional field that exists only for the compiler.
type Op<A, R> = { shape: Shape; args: readonly string[]; types?: { args: A; result: R } };

// A function that returns one value (null for a function that returns nothing).
const value = <A, R>(args: readonly (keyof A & string)[]): Op<A, R> => ({
  shape: 'value',
  args,
});
// A function that returns a list of rows.
const rows = <A, R>(args: readonly (keyof A & string)[]): Op<A, R> => ({
  shape: 'rows',
  args,
});

export const functions = {
  create_game: value<{ p_name: string; p_settings: GameSettings }, string>([
    'p_name',
    'p_settings',
  ]),
  game_preview: rows<{ p_code: string }, GamePreview[]>(['p_code']),
  join_game: value<{ p_code: string }, string>(['p_code']),
  claim_nation: value<{ p_game: string; p_nation: string }, null>(['p_game', 'p_nation']),
  start_game: value<{ p_game: string }, string>(['p_game']),
  set_submitted: value<{ p_phase: string; p_submitted: boolean }, null>(['p_phase', 'p_submitted']),
  phase_submissions: rows<{ p_phase: string }, Submission[]>(['p_phase']),
  set_paused: value<{ p_game: string; p_paused: boolean }, null>(['p_game', 'p_paused']),
  extend_deadline: value<{ p_game: string; p_minutes: number }, string>(['p_game', 'p_minutes']),
  reassign_nation: value<{ p_game: string; p_nation: string }, string>(['p_game', 'p_nation']),
  // Hands a Nation (not the Host's own) to a Computer, which plays the open Phase at once.
  hand_to_computer: value<{ p_game: string; p_nation: string }, null>(['p_game', 'p_nation']),
  // Hands a Computer's Nation to a new Player; returns the invite code, like reassign_nation.
  hand_to_player: value<{ p_game: string; p_nation: string }, string>(['p_game', 'p_nation']),
  leave_in_civil_disorder: value<{ p_game: string; p_nation: string }, null>([
    'p_game',
    'p_nation',
  ]),
  vote_draw: value<{ p_game: string; p_agree: boolean }, boolean>(['p_game', 'p_agree']),
  save_push_subscription: value<{ p_endpoint: string; p_p256dh: string; p_auth: string }, null>([
    'p_endpoint',
    'p_p256dh',
    'p_auth',
  ]),
  remove_push_subscription: value<{ p_endpoint: string }, null>(['p_endpoint']),
  game_view: value<{ p_game: string }, GameView>(['p_game']),
  seat_invites: rows<{ p_game: string }, SeatInvite[]>(['p_game']),
  // Writes to a Channel (p_channel) or, with p_to, to the private Channel with that Nation, made by
  // the first message. Returns the Channel.
  send_message: value<
    { p_game: string; p_body: string; p_channel?: string; p_to?: string },
    string
  >(['p_game', 'p_body', 'p_channel', 'p_to']),
  // Messages in the Game after a seq (0 for all), from the Channels the Player is in.
  channel_messages: rows<{ p_game: string; p_after: number }, MessageRow[]>(['p_game', 'p_after']),
  // A group Channel of your Nation and at least two others (fixed for good), optionally named.
  // Returns the Channel.
  create_group_channel: value<
    { p_game: string; p_nations: string[]; p_name?: string | undefined },
    string
  >(['p_game', 'p_nations', 'p_name']),
  // Marks the Channel read for your Seat up to the last message (seq) you have been shown.
  mark_channel_read: value<{ p_channel: string; p_upto: number }, null>(['p_channel', 'p_upto']),
  // Unread messages per Channel in a Game, and per Game; Channels and Games with none are left out.
  channel_unread: rows<{ p_game: string }, { channel_id: string; unread: number }[]>(['p_game']),
  game_unread: rows<Record<string, never>, { game_id: string; unread: number }[]>([]),
  // Mutes a Channel for your Seat: no push for its messages, though they still count as unread.
  set_channel_muted: value<{ p_channel: string; p_muted: boolean }, null>(['p_channel', 'p_muted']),
  // The Channels in a Game your Seat has muted.
  muted_channels: rows<{ p_game: string }, string[]>(['p_game']),
};

type Read<R> = { query: string; types?: { row: R } };
// A read has at most one parameter ($1), given to the server as the `id` of the request.
const read = <R>(query: string): Read<R> => ({ query });

export const reads = {
  games: read<GameRow>('select * from public.games order by created_at desc'),
  game: read<GameRow>('select * from public.games where id = $1'),
  seats: read<SeatRow>('select * from public.seats where game_id = $1 order by nation'),
  members: read<MemberRow>(`select m.*, (select json_build_object('display_name', p.display_name)
              from public.profiles p where p.id = m.user_id) as profiles
            from public.game_members m where m.game_id = $1`),
  phases: read<PhaseRow>('select * from public.phases where game_id = $1 order by deadline'),
  phase_results: read<{ id: string; results: unknown }>(
    'select id, results from public.phases where id = $1',
  ),
  orders: read<OrdersRow>('select * from public.orders where phase_id = $1'),
  draw_votes: read<DrawVote>('select * from public.draw_votes where phase_id = $1'),
  channels: read<ChannelRow>(`select c.*, array(select cm.nation from public.channel_members cm
              where cm.channel_id = c.id order by cm.nation) as nations
            from public.channels c where c.game_id = $1 order by c.created_at`),
  push_subscriptions: read<PushSub & { user_id: string }>(
    'select endpoint, p256dh, auth, user_id from public.push_subscriptions',
  ),
  profiles: read<{ id: string; display_name: string }>(
    'select id, display_name from public.profiles',
  ),
};

export type FunctionName = keyof typeof functions;
export type ReadName = keyof typeof reads;
export type FunctionArgs<N extends FunctionName> = NonNullable<
  (typeof functions)[N]['types']
>['args'];
export type FunctionResult<N extends FunctionName> = NonNullable<
  (typeof functions)[N]['types']
>['result'];
export type ReadRow<N extends ReadName> = NonNullable<(typeof reads)[N]['types']>['row'];
