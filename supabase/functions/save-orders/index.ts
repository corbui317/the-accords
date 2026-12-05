// Saves a Seat's Orders for the current Phase. Body: { phase_id, orders, submitted? }.
// The Orders are checked against the rules engine (checkOrders, which uses legalOrders), so the
// server accepts exactly the Orders the browser offers. Then the save_orders database function
// stores them, called with the secret key because Players cannot call it themselves.
// Plain fetch against Supabase's REST endpoints: no npm imports, so it boots offline.
import { checkOrders, maps } from '../_shared/rules.js';
import { publishableKey, serverKey } from '../_shared/keys.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

const url = Deno.env.get('SUPABASE_URL') as string;
// Server calls carry the secret key on `apikey` only (secret keys are not JWTs). Calls made with
// the Player's own token carry the publishable key, like the browser does.
const asService = { apikey: serverKey(Deno.env.toObject()) };
const publishable = publishableKey(Deno.env.toObject());

async function select<T>(table: string, query: string): Promise<T | null> {
  const res = await fetch(`${url}/rest/v1/${table}?${query}&limit=1`, { headers: asService });
  const rows = res.ok ? ((await res.json()) as T[]) : [];
  return rows[0] ?? null;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Use POST' }, 405);

  // Who is asking: the session token the browser sent.
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer /i, '');
  const who = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: publishable, Authorization: `Bearer ${token}` },
  });
  const userId = who.ok ? ((await who.json()) as { id?: string }).id : undefined;
  if (!userId) return reply({ error: 'Sign in first' }, 401);

  // Email-link sign-ins need their second factor. The database decides (see the second_factor
  // migration): calling session_ok with the Player's own token is refused when it should be.
  const allowed = await fetch(`${url}/rest/v1/rpc/session_ok`, {
    method: 'POST',
    headers: {
      apikey: publishable,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (!allowed.ok) {
    const err = (await allowed.json().catch(() => ({}))) as { message?: string };
    return reply({ error: err.message ?? 'A second factor is required' }, 403);
  }

  let body: { phase_id?: string; orders?: unknown; submitted?: boolean };
  try {
    body = await req.json();
  } catch {
    return reply({ error: 'Send JSON' }, 400);
  }
  if (typeof body.phase_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.phase_id)) {
    return reply({ error: 'phase_id is needed' }, 400);
  }

  const phase = await select<{ id: string; game_id: string; state_before: unknown }>(
    'phases',
    `id=eq.${body.phase_id}&select=id,game_id,state_before`,
  );
  if (!phase) return reply({ error: 'No such Phase' }, 404);
  const [seat, game] = await Promise.all([
    select<{ nation: string }>(
      'seats',
      `game_id=eq.${phase.game_id}&user_id=eq.${userId}&select=nation`,
    ),
    select<{ map_id: string }>('games', `id=eq.${phase.game_id}&select=map_id`),
  ]);
  if (!seat || !game) return reply({ error: 'You do not hold a Seat in that Game' }, 403);
  const map = maps[game.map_id];
  if (!map) return reply({ error: 'Unknown Map' }, 400);

  const checked = checkOrders(map, phase.state_before, seat.nation, body.orders);
  if (!checked.ok) return reply({ error: checked.error }, 422);

  const saved = await fetch(`${url}/rest/v1/rpc/save_orders`, {
    method: 'POST',
    headers: { ...asService, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      p_user: userId,
      p_phase: phase.id,
      p_orders: checked.orders,
      p_submitted: body.submitted === true,
    }),
  });
  if (!saved.ok) {
    const err = (await saved.json().catch(() => ({}))) as { message?: string };
    return reply({ error: err.message ?? 'Could not save the Orders' }, 409);
  }
  return reply({ ok: true, orders: checked.orders });
});
