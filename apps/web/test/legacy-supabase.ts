// The Supabase test helpers, kept only for the database tests that later tickets move to the app
// server (the scheduler key: #51). Those files are left out of `npm run test:db`
// (see vitest.db.config.ts). Use support.ts.

import { randomUUID } from 'node:crypto';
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

export function admin(): SupabaseClient {
  const { url, secretKey } = localSupabase();
  return createClient(url, secretKey, { auth: { persistSession: false } });
}

// A signed-in Player with a client that only has the publishable key plus their own session,
// exactly what the browser has.
export async function newPlayer(displayName: string): Promise<TestPlayer> {
  const { url, publishableKey } = localSupabase();
  const email = `${displayName.toLowerCase()}-${randomUUID()}@example.test`;
  const created = await admin().auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  await admin().from('profiles').update({ display_name: displayName }).eq('id', id);
  const client = createClient(url, publishableKey, { auth: { persistSession: false } });
  const signedIn = await client.auth.signInWithPassword({ email, password });
  if (signedIn.error) throw signedIn.error;
  return { id, email, client, service: gameService(client) };
}

export function anonymousClient(): SupabaseClient {
  const { url, publishableKey } = localSupabase();
  return createClient(url, publishableKey, { auth: { persistSession: false } });
}

export async function inviteCode(host: TestPlayer, gameId: string): Promise<string> {
  const game = await host.service.getGame(gameId);
  if (!game) throw new Error('Host cannot see their Game');
  return game.invite_code;
}

export async function waitFor<T>(
  what: string,
  check: () => Promise<T | false>,
  ms = 15_000,
): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const found = await check();
    if (found) return found;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
