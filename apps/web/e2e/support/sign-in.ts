import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

export const testPassword = 'test-password-1234';

export function uniqueUsername(label: string): string {
  return `${label}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Creates an account through the sign-up form and lands on the display name screen. A page that
// is already open (an invite link) signs up there, as a Player would.
export async function signUp(page: Page, username: string, password = testPassword): Promise<void> {
  if (page.url() === 'about:blank') await page.goto('/');
  await page.getByRole('button', { name: 'Create an account' }).click();
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Your display name' })).toBeVisible();
}

// A new Player, signed up and named, on their Games list (or the invite they opened signed out).
export async function signUpNamed(page: Page, name: string): Promise<void> {
  await signUp(page, uniqueUsername(name.toLowerCase().slice(0, 6)));
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Save name' }).click();
}
