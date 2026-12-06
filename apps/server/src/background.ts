import type { PoolClient } from 'pg';
import { pool } from './db.ts';
import { sendNotifications } from './notify.ts';
import { resolvePhase, resolvePhases } from './resolve.ts';

// The work the server does on its own. Every minute it resolves the Phases that are ready (a
// Deadline passed) and sends the notifications that are due. The database also asks for it with
// a NOTIFY: on `resolve_phase` (poke_resolver: a Seat submitted, a Game resumed), so the last Seat
// to submit resolves the Phase at once, and on `send_notifications` (poke_notifier: a Phase
// opened). resolve_phase re-checks everything under the Game lock, and each notification is
// claimed before it is sent, so overlapping runs are harmless.

const minute = 60_000;

function log(what: string) {
  return (err: unknown) => console.error(`${what} failed:`, err);
}

let sweeping = false;
async function sweep(): Promise<void> {
  if (sweeping) return;
  sweeping = true;
  try {
    await resolvePhases();
  } finally {
    sweeping = false;
  }
}

function notify(): void {
  sendNotifications().catch(log('Sending notifications'));
}

let stopping = false;
let listener: PoolClient | undefined;
let retryTimer: NodeJS.Timeout | undefined;
let tickTimer: NodeJS.Timeout | undefined;

// Listens on its own connection, and connects again if it drops (the timer covers the gap).
async function listen(): Promise<void> {
  let client: PoolClient | undefined;
  let failed = false;
  const retry = (err: Error) => {
    if (failed || stopping) return;
    failed = true;
    log('Listening')(err);
    if (listener === client) listener = undefined;
    client?.release(err);
    retryTimer = setTimeout(listen, 5_000);
  };
  try {
    client = await pool.connect();
    if (stopping) return client.release();
    listener = client;
    client.on('notification', ({ channel, payload }) => {
      if (channel === 'send_notifications') return notify();
      if (channel !== 'resolve_phase') return;
      (payload ? resolvePhase(payload) : sweep()).catch(log('Resolving'));
    });
    client.on('error', retry);
    await client.query('listen resolve_phase; listen send_notifications');
  } catch (err) {
    retry(err as Error);
  }
}

export function startBackground(): void {
  void listen();
  const tick = () => {
    sweep().catch(log('Resolving'));
    notify();
  };
  tickTimer = setInterval(tick, minute);
  tick();
}

// For shutting down: stops the timers and gives the listening connection back, so the pool can end.
export async function stopBackground(): Promise<void> {
  stopping = true;
  clearInterval(tickTimer);
  clearTimeout(retryTimer);
  const client = listener;
  listener = undefined;
  if (!client) return;
  await client.query('unlisten *').catch(() => {});
  client.release(true);
}
