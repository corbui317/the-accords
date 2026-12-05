import { expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import { gameService } from '../src/game-service';
import { localSupabase } from '../e2e/support/local-supabase';

export type TestPlayer = {
  id: string;
  email: string;
  client: SupabaseClient;
  service: ReturnType<typeof gameService>;
};

const password = 'test-password-1234';
let counter = 0;

export function admin(): SupabaseClient {
  const { url, serviceRoleKey } = localSupabase();
  return createClient(url, serviceRoleKey, { auth: { persistSession: false } });
}

// A signed-in Player with a client that only has the anon key plus their own session,
// exactly what the browser has.
export async function newPlayer(displayName: string): Promise<TestPlayer> {
  const { url, anonKey } = localSupabase();
  const email = `${displayName.toLowerCase()}-${Date.now()}-${counter++}@example.test`;
  const created = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  await admin().from('profiles').update({ display_name: displayName }).eq('id', id);
  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id, email, client, service: gameService(client) };
}

export function anonymousClient(): SupabaseClient {
  const { url, anonKey } = localSupabase();
  return createClient(url, anonKey, { auth: { persistSession: false } });
}

export async function inviteCode(host: TestPlayer, gameId: string): Promise<string> {
  const game = await host.service.getGame(gameId);
  if (!game) throw new Error('Host cannot see their Game');
  return game.invite_code;
}

// The server-side resolve entry point, called the way the scheduled job calls it.
export async function resolveNow(phaseId?: string) {
  const { url, serviceRoleKey } = localSupabase();
  const res = await fetch(`${url}/functions/v1/resolve-phases`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(phaseId ? { phase_id: phaseId } : {}),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { outcomes: { resolved: boolean; reason?: string }[] }).outcomes;
}

// Simulates the Deadline passing.
export async function passDeadline(phaseId: string) {
  const { error } = await admin()
    .from('phases')
    .update({ deadline: new Date(Date.now() - 1000).toISOString() })
    .eq('id', phaseId);
  if (error) throw error;
}
