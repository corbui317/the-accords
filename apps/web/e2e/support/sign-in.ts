import { createClient } from '@supabase/supabase-js';
import type { Page } from '@playwright/test';
import { localSupabase } from './local-supabase';

export function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

// Test-only sign-in: asks local Supabase (with the service role key, which the app never has) for
// a magic link for this email and opens it, so the app signs in exactly as it does from a real email.
export async function testSignIn(
  page: Page,
  email: string,
  baseURL = 'http://localhost:4173',
): Promise<void> {
  const { url, serviceRoleKey } = localSupabase();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const origin = new URL(baseURL).origin;
  const { data, error } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email,
    options: { redirectTo: origin },
  });
  if (error) throw error;
  await page.goto(data.properties.action_link);
}

// Reads the latest email sent to an address from the local inbox (Mailpit) and returns its sign-in link.
export async function emailedLink(email: string): Promise<string> {
  const { mailUrl } = localSupabase();
  for (let i = 0; i < 30; i++) {
    const list = await (
      await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json();
    const id = list.messages?.[0]?.ID;
    if (id) {
      const msg = await (await fetch(`${mailUrl}/api/v1/message/${id}`)).json();
      const m = /href="([^"]*\/auth\/v1\/verify[^"]*)"/.exec(msg.HTML);
      if (m?.[1]) return m[1].replaceAll('&amp;', '&');
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email arrived for ${email}`);
}
