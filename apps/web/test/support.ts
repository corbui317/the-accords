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
