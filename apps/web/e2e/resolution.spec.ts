import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { testSignIn, uniqueEmail } from './support/sign-in';

async function signedInWithName(page: Page, baseURL: string | undefined, name: string) {
  await testSignIn(page, uniqueEmail(name.toLowerCase()), baseURL);
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Save name' }).click();
}

async function openGameTab(page: Page) {
  const tab = page.getByRole('tab', { name: 'Game' });
  if (await tab.isVisible()) await tab.click();
}

test('when both Players submit, the Phase resolves and both see the new Phase without reloading', async ({
  browser,
  baseURL,
}) => {
  const hostPage = await (await browser.newContext()).newPage();
  await signedInWithName(hostPage, baseURL, 'Hostb');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Resolve night');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hostb (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signedInWithName(friendPage, baseURL, 'Friendb');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();

  for (const page of [hostPage, friendPage]) {
    await expect(page.getByTestId('board')).toBeVisible();
    await openGameTab(page);
    await expect(page.getByText('Spring 1901, orders Phase.')).toBeVisible();
    // The countdown names the time zone the browser is in.
    await expect(page.locator('.countdown')).toContainText(/Deadline in .*\(.*[A-Z]{2,5}.*\)/);
  }

  await hostPage.getByRole('button', { name: 'Submit Orders' }).click();
  await expect(hostPage.getByRole('button', { name: 'Withdraw submission' })).toBeVisible();
  // One Player is still to submit: the Phase has not moved on.
  await expect(hostPage.getByText('Spring 1901, orders Phase.')).toBeVisible();

  await friendPage.getByRole('button', { name: 'Submit Orders' }).click();

  // No reloads from here: the server resolves and Realtime brings the new Phase to both.
  for (const page of [hostPage, friendPage]) {
    await expect(page.getByText('Autumn 1901, orders Phase.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Submit Orders' })).toBeVisible();
  }
});
