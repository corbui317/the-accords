import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { emailedLink, freshInbox, testSignIn, uniqueEmail } from './support/sign-in';
import { freshTotpCode } from './support/totp';

// Root cause of the old timeouts: the server refuses a code it has already accepted, so a test that
// enrols with a code and then signs in again with the same secret must wait for the next 30 s
// TOTP step (freshTotpCode). That wait is up to 30 s by itself, on top of the page work, so the
// 30 s default could not hold whenever the step boundary fell badly, and it fails together for
// tests that start at the same moment. Allow two steps of waiting plus the work.
test.setTimeout(90_000);

async function signInByEmail(page: Page, email: string) {
  await freshInbox(email);
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();
  await page.goto(await emailedLink(email));
}

test('an email-link Player enrols an authenticator app, then signs in with a code', async ({
  page,
}) => {
  const email = uniqueEmail('totp');
  await signInByEmail(page, email);

  // Asked to set up a second factor before anything else.
  await expect(page.getByRole('heading', { name: 'Set up a second factor' })).toBeVisible();
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByLabel('Code').fill(await freshTotpCode(secret));
  await page.getByRole('button', { name: 'Verify and finish' }).click();
  await page.getByLabel('Display name').fill('Tess');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();

  // A new session (sign out, email link again) is asked for a code, and a wrong one is refused.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signInByEmail(page, email);
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByLabel('Code').fill(await freshTotpCode(secret));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
});

test('a Player can remove their authenticator app and enrol again', async ({ page }) => {
  const email = uniqueEmail('reenrol');
  await signInByEmail(page, email);
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const first = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByLabel('Code').fill(await freshTotpCode(first));
  await page.getByRole('button', { name: 'Verify and finish' }).click();
  await page.getByLabel('Display name').fill('Rae');
  await page.getByRole('button', { name: 'Save name' }).click();

  await page.getByRole('link', { name: 'Security' }).click();
  await expect(page.getByText(/Authenticator app \(added/)).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();

  // An email-link Player cannot go without a second factor: they are asked to enrol again.
  await expect(page.getByRole('heading', { name: 'Set up a second factor' })).toBeVisible();
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const second = (await page.getByTestId('totp-secret').textContent()) ?? '';
  expect(second).not.toBe(first);
  await page.getByLabel('Code').fill(await freshTotpCode(second));
  await page.getByRole('button', { name: 'Verify and finish' }).click();
  await expect(page.getByRole('region', { name: 'Security' })).toBeVisible();
  await expect(page.getByText(/Authenticator app \(added/)).toBeVisible();
});

test('a signed-in session that counts as Google-equivalent is never asked for a code', async ({
  page,
}) => {
  await testSignIn(page, uniqueEmail('nofactor'));
  await page.getByLabel('Display name').fill('Gus');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Set up a second factor' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toHaveCount(0);
});

test('a failed check of the session is retried, not mistaken for a missing second factor (review)', async ({
  page,
}) => {
  // The server is unreachable or erroring when the app asks whether the session may play.
  let failing = true;
  await page.route('**/rest/v1/rpc/session_ok', (route) =>
    failing
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{"message":"down"}' })
      : route.continue(),
  );
  await testSignIn(page, uniqueEmail('flaky'));
  await expect(page.getByRole('alert')).toContainText(/could not check/i);
  await expect(page.getByRole('heading', { name: 'Set up a second factor' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toHaveCount(0);

  failing = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByLabel('Display name')).toBeVisible();
});
