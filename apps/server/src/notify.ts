import { generateKeyPairSync } from 'node:crypto';
import { pool, serverSecret } from './db.ts';
import { catalogue } from '@accords/maps/data';
import { pendingNations, type GameState } from '@accords/engine';
import { mapLimit } from './throttle.ts';
import { sendWebPush, vapidPublicKey } from './webpush.ts';
import type { Vapid } from './webpush.ts';

// Sends the notifications that are due: "a new Phase has started" and "the Deadline is near and
// you have not submitted". Run by the server's minute timer and when a Phase opens (see
// background.ts). Idempotent: each (Phase, Seat, kind) is claimed before sending.
// The VAPID key pair is made on first start and kept in the database; only the public half
// leaves the server (GET /api/push-key). With service_config.push_sender = 'fake' (set by the
// tests, never by an Operator) each push is only recorded in push_deliveries.

let vapid: Promise<Vapid> | undefined;

export function vapidKeys(): Promise<Vapid> {
  vapid ??= serverSecret('vapid_private_key', () => {
    const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    return privateKey.export({ format: 'jwk' }).d as string;
  }).then((privateKey) => ({
    privateKey,
    publicKey: vapidPublicKey(privateKey),
    // A push service may use it to reach the Operator; any mailto: or https: address will do.
    subject:
      process.env.VAPID_SUBJECT ||
      (process.env.DOMAIN ? `https://${process.env.DOMAIN}` : 'mailto:operator@example.com'),
  }));
  return vapid;
}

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
  state_before: GameState;
  map_id: string;
};
type Sub = { endpoint: string; p256dh: string; auth: string };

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

// Sends the payload to every device the Player turned notifications on for and records each push.
// ok is false when every push service refused with a temporary error (so the caller may retry).
async function deliver(
  keys: Vapid | null,
  userId: string,
  phaseId: string | null,
  kind: string,
  payload: object,
) {
  const { rows: subs } = await pool.query<Sub>(
    'select endpoint, p256dh, auth from public.push_subscriptions where user_id = $1',
    [userId],
  );
  let ok = subs.length === 0;
  let sent = 0;
  // At most six pushes at a time, so one notification cannot hold many connections open.
  await mapLimit(subs, 6, async (sub) => {
    let status: 'sent' | 'gone' | 'failed' | 'fake' = 'fake';
    if (keys) {
      try {
        status = (await sendWebPush(sub, payload, keys)).status;
      } catch {
        status = 'failed';
      }
    }
    if (status === 'gone') {
      await pool.query('delete from public.push_subscriptions where endpoint = $1', [sub.endpoint]);
    }
    if (status !== 'failed') ok = true;
    if (status === 'sent' || status === 'fake') sent++;
    await pool.query(
      `insert into public.push_deliveries (user_id, phase_id, kind, endpoint, payload, status)
       values ($1, $2, $3, $4, $5, $6)`,
      [userId, phaseId, kind, sub.endpoint, JSON.stringify(payload), status],
    );
  });
  return { ok, sent };
}

type MessageCandidate = {
  channel_id: string;
  kind: 'public' | 'private' | 'group';
  name: string | null;
  nations: string[];
  game_id: string;
  game_name: string;
  map_id: string;
  seat_id: string;
  nation: string;
  user_id: string;
  unread: number;
  last_seq: string;
  last_sender: string;
  prev_seq: string | null;
  prev_at: Date | null;
};

function messageNotice(c: MessageCandidate) {
  const names = new Map(catalogue[c.map_id]?.nations.map((n) => [n.id, n.name]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const others = c.nations.filter((n) => n !== c.nation).map(nameOf);
  const channel =
    c.kind === 'public'
      ? 'Everyone'
      : c.kind === 'private'
        ? `Private with ${others.join(', ')}`
        : (c.name ?? `Group with ${others.join(', ')}`);
  return {
    title: c.game_name,
    body:
      c.unread === 1
        ? `${nameOf(c.last_sender)} wrote in ${channel}.`
        : `${c.unread} new messages in ${channel}.`,
    url: `/games/${c.game_id}`,
    tag: `message-${c.channel_id}`,
  };
}

// At most one push per Channel and Seat every 5 minutes (message_notification_candidates leaves out
// the ones told more recently); what arrives in between waits for the next run.
async function sendMessageNotifications(keys: Vapid | null): Promise<number> {
  const { rows } = await pool.query<MessageCandidate>(
    'select * from public.message_notification_candidates()',
  );
  let sent = 0;
  for (const c of rows) {
    // Claim first, so two overlapping runs cannot both send.
    const claimed = await pool.query(
      `insert into public.channel_notices (channel_id, seat_id, last_seq, notified_at)
       values ($1, $2, $3, now())
       on conflict (channel_id, seat_id) do update
         set last_seq = excluded.last_seq, notified_at = now()
         where public.channel_notices.notified_at <= now() - interval '5 minutes'
           and public.channel_notices.last_seq < excluded.last_seq`,
      [c.channel_id, c.seat_id, c.last_seq],
    );
    if (claimed.rowCount === 0) continue;
    const delivered = await deliver(keys, c.user_id, null, 'message', messageNotice(c));
    sent += delivered.sent;
    if (!delivered.ok) {
      await pool.query(
        c.prev_at
          ? 'update public.channel_notices set last_seq = $3, notified_at = $4 where channel_id = $1 and seat_id = $2'
          : 'delete from public.channel_notices where channel_id = $1 and seat_id = $2',
        c.prev_at ? [c.channel_id, c.seat_id, c.prev_seq, c.prev_at] : [c.channel_id, c.seat_id],
      );
    }
  }
  return sent;
}

export async function sendNotifications(): Promise<{ sent: number }> {
  const config = await pool.query(
    `select 1 from public.service_config where key = 'push_sender' and value = 'fake'`,
  );
  const keys = config.rowCount ? null : await vapidKeys();
  const { rows: candidates } = await pool.query<Candidate>(
    `select c.*, g.map_id from public.notification_candidates() c
     join public.games g on g.id = c.game_id`,
  );
  const now = Date.now();
  let sent = 0;
  for (const c of candidates) {
    // Claim first, so two overlapping runs cannot both send.
    const claimed = await pool.query(
      `insert into public.notifications_sent (phase_id, seat_id, kind) values ($1, $2, $3)
       on conflict do nothing`,
      [c.phase_id, c.seat_id, c.kind],
    );
    if (claimed.rowCount === 0) continue;
    // Only Nations with something to order are told (no Units to retreat means nothing to do).
    const map = catalogue[c.map_id];
    if (!map || !pendingNations(map, c.state_before).includes(c.nation)) continue;

    const payload = message(c, now);
    const delivered = await deliver(keys, c.user_id, c.phase_id, c.kind, payload);
    sent += delivered.sent;
    // Every push service refused with a temporary error: free the claim so the next run retries.
    if (!delivered.ok) {
      await pool.query(
        'delete from public.notifications_sent where phase_id = $1 and seat_id = $2 and kind = $3',
        [c.phase_id, c.seat_id, c.kind],
      );
    }
  }
  sent += await sendMessageNotifications(keys);
  return { sent };
}
