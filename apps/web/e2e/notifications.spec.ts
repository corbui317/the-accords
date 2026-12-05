import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import { localSupabase } from './support/local-supabase';
import { testSignIn, uniqueEmail } from './support/sign-in';

// Headless Chromium cannot reach a real push service, so the browser's subscribe call is replaced
// by one that hands back a made-up subscription. Everything else (permission, the Notifications
// page, saving and removing the subscription on the server) is real.
test('a Player turns notifications on and off', async ({ page, context, baseURL }) => {
  const endpoint = `https://push.example.test/send/${Math.random().toString(36).slice(2)}`;
  await context.grantPermissions(['notifications']);
  await page.addInitScript((url) => {
    let subscription: object | null = null;
    PushManager.prototype.getSubscription = async () => subscription as PushSubscription | null;
    PushManager.prototype.subscribe = async () => {
      subscription = {
        endpoint: url,
        toJSON: () => ({ endpoint: url, keys: { p256dh: 'BCVxsr7N', auth: 'BTBZMqHH' } }),
        unsubscribe: async () => {
          subscription = null;
          return true;
        },
      };
      return subscription as unknown as PushSubscription;
    };
  }, endpoint);

  const email = uniqueEmail('push');
  await testSignIn(page, email, baseURL);
  await page.getByLabel('Display name').fill('Pat');
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.getByRole('link', { name: 'Notifications' }).click();
  await expect(page.getByText('Notifications are off on this device.')).toBeVisible();

  const { url, serviceRoleKey } = localSupabase();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const saved = async () =>
    (await admin.from('push_subscriptions').select('endpoint').eq('endpoint', endpoint)).data;

  await page.getByRole('button', { name: 'Turn on notifications' }).click();
  await expect(page.getByText('Notifications are on for this device.')).toBeVisible();
  await expect.poll(saved).toHaveLength(1);

  await page.getByRole('button', { name: 'Turn off notifications' }).click();
  await expect(page.getByText('Notifications are off on this device.')).toBeVisible();
  await expect.poll(saved).toHaveLength(0);
});
