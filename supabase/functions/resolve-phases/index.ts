// Resolves Phases with the rules engine. Body: {} to look at every Phase that might be ready
// (what the scheduled job sends), or { phase_id } for one Phase. Only the server calls this:
// the request must carry our secret key on the `apikey` header.
//
// A Phase is resolved when its Deadline has passed, or when every Seat that has something to
// order has submitted (also when no Seat with a Player has anything to order). Games that are paused or not in play are left alone. Seats with no Orders
// get the engine's defaults (Units hold; retreats and adjustments follow the rule book).
// The resolve_phase database function stores the outcome and is idempotent, so two callers
// racing on one Phase resolve it once.
import { adjudicate, maps, pendingNations } from '../_shared/rules.js';
import { fromScheduler, serverKey } from '../_shared/keys.ts';

const url = Deno.env.get('SUPABASE_URL') as string;
const serviceKey = serverKey(Deno.env.toObject());
// Secret keys are not JWTs: they go on `apikey` only, never as a bearer token.
const asService = { apikey: serviceKey };

type Seat = { id: string; nation: string; user_id: string | null };
type OrderRow = { seat_id: string; orders: unknown[]; submitted: boolean; updated_at: string };

async function rows<T>(table: string, query: string): Promise<T[]> {
  const res = await fetch(`${url}/rest/v1/${table}?${query}`, { headers: asService });
  if (!res.ok) throw new Error(`Could not read ${table}: ${await res.text()}`);
  return (await res.json()) as T[];
}

async function rpc<T>(name: string, args: object): Promise<T> {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { ...asService, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!res.ok) throw new Error(`${name} failed: ${await res.text()}`);
  return (await res.json()) as T;
}

type Outcome = { phase_id: string; resolved: boolean; reason?: string; next_phase_id?: string };

async function resolvePhase(phaseId: string): Promise<Outcome> {
  const skip = (reason: string): Outcome => ({ phase_id: phaseId, resolved: false, reason });
  const [phase] = await rows<{
    id: string;
    game_id: string;
    deadline: string;
    state_before: unknown;
    resolved_at: string | null;
  }>('phases', `id=eq.${phaseId}&select=id,game_id,deadline,state_before,resolved_at`);
  if (!phase) return skip('no such Phase');
  if (phase.resolved_at) return skip('already resolved');
  const [game] = await rows<{
    map_id: string;
    status: string;
    paused: boolean;
    current_phase_id: string | null;
  }>('games', `id=eq.${phase.game_id}&select=map_id,status,paused,current_phase_id`);
  if (!game || game.status !== 'active') return skip('Game not in play');
  if (game.paused) return skip('Game paused');
  if (game.current_phase_id !== phase.id) return skip('not the current Phase');
  const map = maps[game.map_id];
  if (!map) return skip('unknown Map');

  const [seats, saved] = await Promise.all([
    rows<Seat>('seats', `game_id=eq.${phase.game_id}&select=id,nation,user_id`),
    rows<OrderRow>('orders', `phase_id=eq.${phase.id}&select=seat_id,orders,submitted,updated_at`),
  ]);
  const byseat = new Map(saved.map((o) => [o.seat_id, o]));
  const pending = new Set(pendingNations(map, phase.state_before) as string[]);
  const waiting = seats.filter((s) => s.user_id && pending.has(s.nation));
  const humansPlaying = seats.some((s) => s.user_id);
  const due = Date.now() >= new Date(phase.deadline).getTime();
  // With nobody to wait for (only Civil Disorder Nations have anything to order) the Phase is
  // ready at once, as long as some Player is in the Game: a Game with no Players waits for its
  // Deadline instead of racing through Phases.
  const everyoneSubmitted =
    waiting.every((s) => byseat.get(s.id)?.submitted) && (waiting.length > 0 || humansPlaying);
  if (!due && !everyoneSubmitted) return skip('not ready');

  // Orders saved but not submitted still count at the Deadline. Nations without a Player
  // (Civil Disorder) never have Orders.
  const humans = new Set(seats.filter((s) => s.user_id).map((s) => s.id));
  const orders = saved.filter((o) => humans.has(o.seat_id)).flatMap((o) => o.orders);
  // Nations nobody plays are in Civil Disorder, whoever held the Seat when the Game began.
  const position = {
    ...(phase.state_before as object),
    civilDisorder: seats.filter((s) => !s.user_id).map((s) => s.nation),
  };
  const { results, nextState } = adjudicate(map, position, orders);

  const missed = waiting
    .filter((s) => {
      const o = byseat.get(s.id);
      return !o || (!o.submitted && o.orders.length === 0);
    })
    .map((s) => s.id);
  const played = waiting.filter((s) => !missed.includes(s.id)).map((s) => s.id);

  const next = await rpc<string | null>('resolve_phase', {
    p_phase: phase.id,
    p_results: results,
    p_next_state: nextState,
    p_played: played,
    p_missed: missed,
    // What this decision was based on: resolve_phase refuses if either has changed since.
    p_deadline: phase.deadline,
    p_orders_count: saved.length,
    p_orders_seen:
      saved
        .map((o) => o.updated_at)
        .sort()
        .at(-1) ?? null,
  });
  return next
    ? { phase_id: phase.id, resolved: true, next_phase_id: next }
    : skip('resolved by someone else');
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return Response.json({ error: 'Use POST' }, { status: 405 });
  if (!fromScheduler(req, Deno.env.toObject()))
    return Response.json({ error: 'Not allowed' }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as { phase_id?: string };
  const ids =
    typeof body.phase_id === 'string'
      ? [body.phase_id]
      : await rpc<string[]>('candidate_phases', {});
  if (ids.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) {
    return Response.json({ error: 'phase_id must be a uuid' }, { status: 400 });
  }
  const outcomes: Outcome[] = [];
  for (const id of ids) {
    try {
      outcomes.push(await resolvePhase(id));
    } catch (err) {
      outcomes.push({ phase_id: id, resolved: false, reason: (err as Error).message });
    }
  }
  return Response.json({ outcomes });
});
