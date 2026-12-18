import { functions, reads } from '@accords/api';
import { checkOrders, type GameState } from '@accords/engine';
import { catalogue } from '@accords/maps/data';
import { asPlayer, pool } from './db.ts';
import { endpointProblem } from './netguard.ts';

// The game API (the operations are listed in packages/api). Every Player action is one Postgres function from apps/server/migrations, called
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

export async function callFunction(
  playerId: string,
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  if (!Object.hasOwn(functions, name)) throw new GameError('No such function', 404);
  const { shape } = functions[name as keyof typeof functions];
  if (name === 'create_game') {
    const settings = args.p_settings as { map_id?: unknown } | undefined;
    // No map_id (or null) means the database's default Map.
    if (settings?.map_id != null && !Object.hasOwn(catalogue, String(settings.map_id))) {
      throw new GameError('Unknown Map');
    }
  }
  if (name === 'save_push_subscription') {
    // A Player chooses where the server sends pushes, so the address must be a public https one.
    const problem = endpointProblem(args.p_endpoint);
    if (problem) throw new GameError(problem);
  }
  const keys = Object.keys(args);
  if (keys.some((k) => !/^p_[a-z0-9_]+$/.test(k))) throw new GameError('Bad argument name');
  // Named arguments; objects (a Game's settings) go as JSON, lists as Postgres arrays.
  const params = keys.map((k) => {
    const v = args[k];
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : v;
  });
  const call = `public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
  // A list of rows as JSON, or the one value as JSON (null for a function that returns nothing).
  const sql =
    shape === 'rows'
      ? `select coalesce(json_agg(t), '[]') as v from ${call} t`
      : `select to_json(${call}) as v`;
  return asPlayer(playerId, async (db) => (await db.query(sql, params)).rows[0].v);
}

export async function read(playerId: string, name: string, param?: string): Promise<unknown[]> {
  if (!Object.hasOwn(reads, name)) throw new GameError('Nothing to read there', 404);
  const { query } = reads[name as keyof typeof reads];
  const params = query.includes('$1') ? [param ?? null] : [];
  return asPlayer(playerId, async (db) => {
    const { rows } = await db.query(
      `select coalesce(json_agg(t), '[]') as v from (${query}) t`,
      params,
    );
    return rows[0].v as unknown[];
  });
}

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
  const { rows } = await pool.query<{ state_before: GameState; map_id: string; nation: string }>(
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
  const map = catalogue[phase.map_id];
  if (!map) throw new GameError('Unknown Map');
  const checked = checkOrders(map, phase.state_before, phase.nation, body.orders);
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
