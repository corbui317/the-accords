import { createClient } from '@supabase/supabase-js';
import type { Page } from '@playwright/test';
import { localSupabase } from './local-supabase';

export function uniqueEmail(label: string): string {
  return `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
}

// Test-only sign-in: creates the user with the service role key (which the app never has), signs in
// with a password, and hands the browser that session. Password sessions count as fully signed in
// only on local Supabase (`allow_password_sessions` in supabase/seed.sql), standing in for a Google
// sign-in. Email-link sign-ins, which need a second factor, are tested in second-factor.spec.ts.
export async function testSignIn(
  page: Page,
  email: string,
  baseURL = 'http://localhost:4173',
): Promise<void> {
  const { url, anonKey, serviceRoleKey } = localSupabase();
  const password = 'test-password-1234';
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error && !/already/i.test(created.error.message)) throw created.error;
  const client = createClient(url, anonKey, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw error;
  const key = `sb-${new URL(url).hostname.split('.')[0] ?? ''}-auth-token`;
  await page.addInitScript(
    ({ k, v }) => {
      // Only before the first load in this browser context, so signing out stays signed out.
      if (!window.localStorage.getItem(k) && !window.sessionStorage.getItem('seeded')) {
        window.localStorage.setItem(k, v);
        window.sessionStorage.setItem('seeded', '1');
      }
    },
    { k: key, v: JSON.stringify(data.session) },
  );
  await page.goto(new URL('/', baseURL).href);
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

// Empties an address's inbox so the next emailedLink is certain to be a new email, and waits out
// Auth's limit on how often one address can be emailed.
export async function freshInbox(email: string): Promise<void> {
  const { mailUrl } = localSupabase();
  await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`, {
    method: 'DELETE',
  });
  await new Promise((r) => setTimeout(r, 1500));
}
