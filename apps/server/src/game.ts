import { asPlayer, pool } from './db.ts';

// The game API. Every Player action is one Postgres function from apps/server/migrations, called
// as the signed-in Player (asPlayer), so row-level security and the functions' own checks decide
// what is allowed.

export class GameError extends Error {
  status: number;
  /** Extra fields for the JSON answer, such as the reason for each refused Order. */
  extra: Record<string, unknown>;
  constructor(message: string, status = 400, extra: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

// The functions a Player may call, and what each returns: a list of rows or one value.
const functions: Record<string, 'rows' | 'value'> = {
  create_game: 'value',
  game_preview: 'rows',
  join_game: 'value',
  claim_nation: 'value',
  start_game: 'value',
  set_submitted: 'value',
  phase_submissions: 'rows',
  set_paused: 'value',
  extend_deadline: 'value',
  reassign_nation: 'value',
  leave_in_civil_disorder: 'value',
  vote_draw: 'value',
  save_push_subscription: 'value',
  remove_push_subscription: 'value',
  seat_invites: 'rows',
};

// What a Player may read, each with at most one parameter. Row-level security filters the rows.
const reads: Record<string, string> = {
  games: 'select * from public.games order by created_at desc',
  game: 'select * from public.games where id = $1',
  seats: 'select * from public.seats where game_id = $1 order by nation',
  members: `select m.*, (select json_build_object('display_name', p.display_name)
              from public.profiles p where p.id = m.user_id) as profiles
            from public.game_members m where m.game_id = $1`,
  phases: 'select * from public.phases where game_id = $1 order by deadline',
  orders: 'select * from public.orders where phase_id = $1',
  draw_votes: 'select * from public.draw_votes where phase_id = $1',
  push_subscriptions: 'select endpoint, p256dh, auth, user_id from public.push_subscriptions',
  profiles: 'select id, display_name from public.profiles',
};

export async function callFunction(
  playerId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const returns = functions[name];
  if (!returns) throw new GameError('No such function', 404);
  const keys = Object.keys(args);
  if (keys.some((k) => !/^p_[a-z0-9_]+$/.test(k))) throw new GameError('Bad argument name');
  // Named arguments; objects (a Game's settings) go as JSON.
  const params = keys.map((k) => {
    const v = args[k];
    return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
  });
  const call = `public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
  // A list of rows as JSON, or the one value as JSON (null for a function that returns nothing).
  const sql =
    returns === 'rows'
      ? `select coalesce(json_agg(t), '[]') as v from ${call} t`
      : `select to_json(${call}) as v`;
  return asPlayer(playerId, async (db) => (await db.query(sql, params)).rows[0].v);
}

export async function read(playerId: string, name: string, param?: string): Promise<unknown[]> {
  const query = reads[name];
  if (!query) throw new GameError('Nothing to read there', 404);
  const params = query.includes('$1') ? [param ?? null] : [];
  return asPlayer(playerId, async (db) => {
    const { rows } = await db.query(
      `select coalesce(json_agg(t), '[]') as v from (${query}) t`,
      params,
    );
    return rows[0].v as unknown[];
  });
}

// The rules engine, the Maps and the Order checks, bundled into plain JavaScript by
// `npm run build:rules` (Node cannot load the TypeScript workspace packages directly).
type Checked =
  | { ok: true; orders: unknown[] }
  | { ok: false; error: string; problems: unknown[]; general: string[] };
type Rules = {
  maps: Record<string, unknown>;
  checkOrders: (map: unknown, state: unknown, nation: string, orders: unknown) => Checked;
  adjudicate: (
    map: unknown,
    state: unknown,
    orders: unknown[],
  ) => { results: unknown; nextState: unknown };
  pendingNations: (map: unknown, state: unknown) => string[];
};
const rulesFile = new URL('../rules.js', import.meta.url).href;
export const rules = (await import(rulesFile)) as Rules;

const uuid = /^[0-9a-f-]{36}$/i;

// Saves the Player's Orders for a Phase. The engine checks them first, so the server accepts
// exactly the Orders the browser offers; then save_orders (which Players cannot call themselves)
// stores them, refusing after the Deadline, while paused, or for a Seat in Civil Disorder.
export async function saveOrders(
  playerId: string,
  body: Record<string, unknown>,
): Promise<{ orders: unknown[] }> {
  const phaseId = body.phase_id;
  if (typeof phaseId !== 'string' || !uuid.test(phaseId)) {
    throw new GameError('phase_id is needed');
  }
  const { rows } = await pool.query<{ state_before: unknown; map_id: string; nation: string }>(
    `select p.state_before, g.map_id, s.nation
     from public.phases p
     join public.games g on g.id = p.game_id
     left join public.seats s on s.game_id = p.game_id and s.user_id = $2
     where p.id = $1`,
    [phaseId, playerId],
  );
  const phase = rows[0];
  if (!phase) throw new GameError('No such Phase', 404);
  if (!phase.nation) throw new GameError('You do not hold a Seat in that Game', 403);
  const map = rules.maps[phase.map_id];
  if (!map) throw new GameError('Unknown Map');
  const checked = rules.checkOrders(map, phase.state_before, phase.nation, body.orders);
  if (!checked.ok) {
    throw new GameError(checked.error, 422, {
      problems: checked.problems,
      general: checked.general,
    });
  }
  await pool.query('select public.save_orders($1, $2, $3, $4)', [
    playerId,
    phaseId,
    JSON.stringify(checked.orders),
    body.submitted === true,
  ]);
  return { orders: checked.orders };
}
