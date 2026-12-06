import { expect, test } from '@playwright/test';
import { signUp, testPassword, uniqueUsername } from './support/sign-in';
import { totpCode } from './support/totp';

// Players without two-factor are never asked for a code: see sign-in.spec.ts.
test('a Player adds an authenticator app, signs in with password then code, and removes it', async ({
  page,
}) => {
  const username = uniqueUsername('totp');
  await signUp(page, username);
  await page.getByLabel('Display name').fill('Tess');
  await page.getByRole('button', { name: 'Save name' }).click();

  await page.getByRole('link', { name: 'Security' }).click();
  await page.getByRole('button', { name: 'Add authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByLabel('Code').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Your authenticator app is on')).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(testPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong code');
  // The code used to turn it on is spent, so use the next step's (one step of drift is allowed).
  await page.getByLabel('Code').fill(totpCode(secret, Date.now() + 30_000));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page.getByText('Your authenticator app is on')).toBeVisible();

  await page.getByLabel('Code').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Remove authenticator app' }).click();
  await expect(page.getByText('Two-factor is off')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(testPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Two-factor is off')).toBeVisible();
});
