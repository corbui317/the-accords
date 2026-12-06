import type { PoolClient } from 'pg';
import { pool } from './db.ts';
import { resolvePhase, resolvePhases } from './resolve.ts';

// The work the server does on its own. Every minute it resolves the Phases that are ready (a
// Deadline passed). The database also asks for it with a NOTIFY on `resolve_phase` (poke_resolver:
// a Seat submitted, a Game resumed), so the last Seat to submit resolves the Phase at once.
// resolve_phase re-checks everything under the Game lock, so overlapping runs are harmless.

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

// Listens on its own connection, and connects again if it drops (the timer covers the gap).
async function listen(): Promise<void> {
  let client: PoolClient | undefined;
  let failed = false;
  const retry = (err: Error) => {
    if (failed) return;
    failed = true;
    log('Listening')(err);
    client?.release(err);
    setTimeout(listen, 5_000);
  };
  try {
    client = await pool.connect();
    client.on('notification', ({ channel, payload }) => {
      if (channel !== 'resolve_phase') return;
      (payload ? resolvePhase(payload) : sweep()).catch(log('Resolving'));
    });
    client.on('error', retry);
    await client.query('listen resolve_phase');
  } catch (err) {
    retry(err as Error);
  }
}

export function startBackground(): void {
  void listen();
  setInterval(() => sweep().catch(log('Resolving')), minute);
  sweep().catch(log('Resolving'));
}
