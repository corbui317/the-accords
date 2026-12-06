import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signUpNamed } from './support/sign-in';

async function openGameTab(page: Page) {
  const tab = page.getByRole('tab', { name: 'Game' });
  if (await tab.isVisible()) await tab.click();
}

test('when both Players submit, the Phase resolves and both see the new Phase without reloading', async ({
  browser,
  baseURL,
}) => {
  // Two waits for the 15 second refresh.
  test.setTimeout(60_000);
  const hostPage = await (await browser.newContext()).newPage();
  await signUpNamed(hostPage, 'Hostb');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Resolve night');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hostb (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signUpNamed(friendPage, 'Friendb');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();

  for (const page of [hostPage, friendPage]) {
    // The friend's lobby picks up the start with its 15 second refresh.
    await expect(page.getByTestId('board')).toBeVisible({ timeout: 20_000 });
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

  // No reloads from here: the server resolves and the 15 second refresh brings the new Phase.
  for (const page of [hostPage, friendPage]) {
    await expect(page.getByText('Autumn 1901, orders Phase.')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: 'Submit Orders' })).toBeVisible();
  }
});
