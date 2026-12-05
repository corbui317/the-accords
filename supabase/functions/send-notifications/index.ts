// Sends the notifications that are due: "a new Phase has started" and "the Deadline is near and
// you have not submitted". Secret key on `apikey` only; woken by the database (a new Phase, and a
// scheduled job every minute). Idempotent: each (Phase, Seat, kind) is claimed before sending.
// Plain fetch plus _shared/webpush.ts (Web Crypto): no npm imports, so it boots offline.
// Sending is real Web Push signed with VAPID_PRIVATE_KEY and VAPID_SUBJECT, unless the database
// row service_config.push_sender is 'fake' (local seed only): then each push is only recorded.
import { pendingNations, maps } from '../_shared/rules.js';
import { fromScheduler, serverKey } from '../_shared/keys.ts';
import { sendWebPush, vapidPublicKey } from '../_shared/webpush.ts';

const url = Deno.env.get('SUPABASE_URL') as string;
const serviceKey = serverKey(Deno.env.toObject());
// Secret keys are not JWTs: they go on `apikey` only, never as a bearer token.
const asService = { apikey: serviceKey };
const json = { ...asService, 'Content-Type': 'application/json' };

type Candidate = {
  kind: 'new_phase' | 'deadline_soon';
  phase_id: string;
  game_id: string;
  game_name: string;
  seat_id: string;
  nation: string;
  user_id: string;
  phase_kind: string;
  season: string;
  year: number;
  deadline: string;
  state_before: unknown;
};
type Sub = { endpoint: string; p256dh: string; auth: string; user_id: string };

async function rest<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    ...init,
    headers: { ...json, ...init?.headers },
  });
  if (!res.ok) throw new Error(`${path} failed: ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

const seasonName: Record<string, string> = { spring: 'Spring', autumn: 'Autumn', winter: 'Winter' };

function message(c: Candidate, now: number) {
  const phase = `${seasonName[c.season] ?? c.season} ${c.year}, ${c.phase_kind} Phase`;
  const minutes = Math.max(1, Math.round((new Date(c.deadline).getTime() - now) / 60_000));
  const left =
    minutes >= 90
      ? `about ${Math.round(minutes / 60)} hours`
      : `${minutes} minute${minutes === 1 ? '' : 's'}`;
  return {
    title: c.game_name,
    body:
      c.kind === 'new_phase'
        ? `${phase} has begun. Your Orders are wanted.`
        : `${phase} ends in ${left} and you have not submitted your Orders.`,
    url: `/games/${c.game_id}`,
    tag: `${c.kind}-${c.phase_id}`,
  };
}

async function run() {
  const [config] = await rest<{ value: string }[]>(
    'service_config?key=eq.push_sender&select=value',
  );
  const fake = config?.value === 'fake';
  const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  const subject = Deno.env.get('VAPID_SUBJECT');
  if (!fake && (!privateKey || !subject))
    return { sent: 0, skipped: 'VAPID keys are not configured' };
  const vapid = fake
    ? null
    : { privateKey: privateKey!, subject: subject!, publicKey: vapidPublicKey(privateKey!) };

  const candidates = await rest<Candidate[]>('rpc/notification_candidates', {
    method: 'POST',
    body: '{}',
  });
  const now = Date.now();
  let sent = 0;
  for (const c of candidates) {
    const map =
      maps[
        (await rest<{ map_id: string }[]>(`games?id=eq.${c.game_id}&select=map_id`))[0]?.map_id ??
          ''
      ];
    // Claim first, so two overlapping runs cannot both send.
    const claimed = await rest<unknown[]>('notifications_sent', {
      method: 'POST',
      headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ phase_id: c.phase_id, seat_id: c.seat_id, kind: c.kind }),
    });
    if (claimed.length === 0) continue;
    // Only Nations with something to order are told (no Units to retreat means nothing to do).
    if (!map || !(pendingNations(map, c.state_before) as string[]).includes(c.nation)) continue;

    const subs = await rest<Sub[]>(
      `push_subscriptions?user_id=eq.${c.user_id}&select=endpoint,p256dh,auth,user_id`,
    );
    const payload = message(c, now);
    let delivered = subs.length === 0;
    for (const sub of subs) {
      let status: 'sent' | 'gone' | 'failed' | 'fake' = 'fake';
      if (vapid) {
        try {
          status = (await sendWebPush(sub, payload, vapid)).status;
        } catch {
          status = 'failed';
        }
      }
      if (status === 'gone') {
        await rest(`push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`, {
          method: 'DELETE',
        });
      }
      if (status !== 'failed') delivered = true;
      if (status === 'sent' || status === 'fake') sent++;
      await rest('push_deliveries', {
        method: 'POST',
        body: JSON.stringify({
          user_id: c.user_id,
          phase_id: c.phase_id,
          kind: c.kind,
          endpoint: sub.endpoint,
          payload,
          status,
        }),
      });
    }
    // Every push service refused with a temporary error: free the claim so the next run retries.
    if (!delivered) {
      await rest(
        `notifications_sent?phase_id=eq.${c.phase_id}&seat_id=eq.${c.seat_id}&kind=eq.${c.kind}`,
        { method: 'DELETE' },
      );
    }
  }
  return { sent };
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return Response.json({ error: 'Use POST' }, { status: 405 });
  if (!fromScheduler(req, Deno.env.toObject()))
    return Response.json({ error: 'Not allowed' }, { status: 401 });
  try {
    return Response.json(await run());
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 500 });
  }
});
