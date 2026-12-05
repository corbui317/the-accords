import { expect, test } from '@playwright/test';
import { emailedLink, testSignIn, uniqueEmail } from './support/sign-in';
import { freshTotpCode } from './support/totp';

test('a Player signs in with an email link, names themselves, and stays signed in', async ({
  page,
  baseURL,
}) => {
  const email = uniqueEmail('link');
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByText('Check your email')).toBeVisible();

  await page.goto(await emailedLink(email));
  // Email-link sign-ins must add a second factor first (see second-factor.spec.ts).
  await page.getByRole('button', { name: 'Set up authenticator app' }).click();
  const secret = (await page.getByTestId('totp-secret').textContent()) ?? '';
  await page.getByLabel('Code').fill(await freshTotpCode(secret));
  await page.getByRole('button', { name: 'Verify and finish' }).click();
  await page.getByLabel('Display name').fill('Ada');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  expect(baseURL).toBeTruthy();
});

test('a signed-in Player sees an empty Games list', async ({ page, baseURL }) => {
  await testSignIn(page, uniqueEmail('empty'), baseURL);
  await page.getByLabel('Display name').fill('Grace');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await expect(page.getByText('You are not in any Games yet.')).toBeVisible();
});

test('a Player can change their display name', async ({ page, baseURL }) => {
  await testSignIn(page, uniqueEmail('rename'), baseURL);
  await page.getByLabel('Display name').fill('Old');
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.getByRole('button', { name: 'Change name' }).click();
  await page.getByLabel('Display name').fill('New');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('New', { exact: true })).toBeVisible();
});

test('the sign-in page offers Google sign-in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Sign in with Google' })).toBeVisible();
});
