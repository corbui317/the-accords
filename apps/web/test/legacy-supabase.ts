// The Supabase test helpers, kept only for the database tests that later tickets move to the app
// server (resolution and retreats: #45, notifications: #46, second factor: #47, scheduler key:
// #51). Those files are left out of `npm run test:db` (see vitest.db.config.ts). Use support.ts.

import { createHmac, randomUUID } from 'node:crypto';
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

// The server-side resolve entry point, called the way the scheduled job calls it.
export async function resolveNow(phaseId?: string) {
  const { url, secretKey } = localSupabase();
  const res = await fetch(`${url}/functions/v1/resolve-phases`, {
    method: 'POST',
    headers: { apikey: secretKey, 'Content-Type': 'application/json' },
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

// A signed-in session for a user whose sign-in method we choose: `methods` are the Supabase
// authentication methods ('otp' for an email link, 'oauth' for Google, 'password'), which the server
// reads from the session token. Built by signing the token with the local development JWT secret.
export function sessionToken(userId: string, methods: string[], aal: 'aal1' | 'aal2' = 'aal1') {
  const { jwtSecret } = localSupabase();
  const now = Math.floor(Date.now() / 1000);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({
    iss: 'supabase-demo',
    sub: userId,
    role: 'authenticated',
    aud: 'authenticated',
    aal,
    amr: methods.map((method) => ({ method, timestamp: now })),
    session_id: crypto.randomUUID(),
    iat: now,
    exp: now + 3600,
  })}`;
  return `${body}.${createHmac('sha256', jwtSecret).update(body).digest('base64url')}`;
}

// A client signed in the way `methods` says, without going through Auth (see sessionToken).
export function clientWithSession(token: string): SupabaseClient {
  const { url, publishableKey } = localSupabase();
  return createClient(url, publishableKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

// A Player who signed in with an email link (no password, no second factor yet).
export async function emailLinkPlayer(displayName: string) {
  const { url, publishableKey } = localSupabase();
  const email = `${displayName.toLowerCase()}-${randomUUID()}@example.test`;
  const created = await admin().auth.admin.createUser({ email, email_confirm: true });
  if (created.error) throw created.error;
  const id = created.data.user.id;
  await admin().from('profiles').update({ display_name: displayName }).eq('id', id);
  return { id, email, signIn: () => emailLinkClient(email), url, publishableKey };
}

// Signs in with a freshly generated email link, as clicking the link in an email does.
export async function emailLinkClient(email: string): Promise<SupabaseClient> {
  const link = await admin().auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const client = anonymousClient();
  const verified = await client.auth.verifyOtp({
    token_hash: link.data.properties.hashed_token,
    type: 'magiclink',
  });
  if (verified.error) throw verified.error;
  return client;
}

// Asks the notification sender to send what is due, the way the scheduled job does.
export async function notifyNow() {
  const { url, secretKey } = localSupabase();
  const res = await fetch(`${url}/functions/v1/send-notifications`, {
    method: 'POST',
    headers: { apikey: secretKey, 'Content-Type': 'application/json' },
    body: '{}',
  });
  expect(res.status).toBe(200);
}

export type Delivery = {
  kind: string;
  endpoint: string;
  status: string;
  payload: { title: string; body: string; url: string };
};

// Everything the (fake) push sender has been asked to send to a Player so far.
export async function deliveriesTo(userId: string): Promise<Delivery[]> {
  const { data, error } = await admin()
    .from('push_deliveries')
    .select('kind, endpoint, status, payload')
    .eq('user_id', userId)
    .order('created_at');
  if (error) throw error;
  return data as Delivery[];
}

let pushCounter = 0;
// Turns notifications on for a Player's "device" with a made-up subscription.
export async function subscribe(player: TestPlayer) {
  const sub = {
    endpoint: `https://push.example.test/send/${player.id}-${Date.now()}-${pushCounter++}`,
    p256dh:
      'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  };
  await player.service.savePushSubscription(sub);
  return sub;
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
