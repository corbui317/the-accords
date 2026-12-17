import { expect, test } from '@playwright/test';
import { signUp, testPassword, uniqueUsername } from './support/sign-in';

test('a Player creates an account, names themselves, stays signed in, signs out and back in', async ({
  page,
}) => {
  const username = uniqueUsername('ada');
  await signUp(page, username);
  await page.getByLabel('Display name').fill('Ada');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.getByLabel('Username').fill(username.toUpperCase());
  await page.getByLabel('Password').fill(testPassword);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByText('Ada', { exact: true })).toBeVisible();
});

test('a Player can change their display name', async ({ page }) => {
  await signUp(page, uniqueUsername('rename'));
  await page.getByLabel('Display name').fill('Old');
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.getByRole('button', { name: 'Change name' }).click();
  await page.getByLabel('Display name').fill('New');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByText('New', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('New', { exact: true })).toBeVisible();
});

test('a username is taken only once', async ({ page }) => {
  const username = uniqueUsername('taken');
  await signUp(page, username);
  await page.context().clearCookies();
  await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill('another-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toHaveText('That username is taken');
});

test('a wrong password is refused, and there is no email sign-in', async ({ page }) => {
  const username = uniqueUsername('wrong');
  await signUp(page, username);
  await page.context().clearCookies();
  await page.goto('/');
  await expect(page.getByLabel('Email')).toHaveCount(0);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('Wrong username or password');
});

test('with invite-only off and no Google, neither an invite code nor Google appears', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await page.getByRole('button', { name: 'Create an account' }).click();
  await expect(page.getByLabel('Username')).toBeVisible();
  await expect(page.getByLabel('Invite code')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Sign in with Google' })).toHaveCount(0);
});
