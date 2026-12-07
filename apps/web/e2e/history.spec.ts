import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { tapProvince } from './support/tap';
import { signUpNamed } from './support/sign-in';

async function openTab(page: Page, name: 'Map' | 'Game') {
  const tab = page.getByRole('tab', { name });
  if (await tab.isVisible()) await tab.click();
}

test('after a Phase resolves, everyone steps back to it and sees all the Orders on the Map', async ({
  browser,
  baseURL,
}) => {
  // Two waits for the 15 second refresh: the start, then the new Phase.
  test.setTimeout(60_000);
  const hostPage = await (await browser.newContext()).newPage();
  await signUpNamed(hostPage, 'Hosth');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('History night');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hosth (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signUpNamed(friendPage, 'Friendh');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();

  // No history yet: there is only one Phase.
  await expect(hostPage.getByTestId('board')).toBeVisible();
  await expect(hostPage.getByRole('navigation', { name: 'History' })).toHaveCount(0);

  // England moves the Army from Liverpool to Yorkshire; France sends nothing.
  const saved = hostPage.waitForResponse(
    (r) => r.url().includes('/api/orders') && r.request().method() === 'POST',
  );
  await tapProvince(hostPage, 'lvp');
  await hostPage.getByRole('button', { name: 'Move', exact: true }).click();
  await tapProvince(hostPage, 'yor');
  await saved;
  await openTab(hostPage, 'Game');
  await hostPage.getByRole('button', { name: 'Submit Orders' }).click();
  // The Game screen replaces the lobby when the Host starts (the friend's with its 15 second
  // refresh); wait for it before using tabs.
  await expect(friendPage.getByTestId('board')).toBeVisible({ timeout: 20_000 });
  await openTab(friendPage, 'Game');
  await friendPage.getByRole('button', { name: 'Submit Orders' }).click();

  for (const page of [hostPage, friendPage]) {
    await openTab(page, 'Game');
    await expect(page.getByText('Autumn 1901, orders Phase.')).toBeVisible({ timeout: 20_000 });
    await openTab(page, 'Map');
    const history = page.getByRole('navigation', { name: 'History' });
    await expect(history).toContainText('Viewing Autumn 1901, orders');
    await expect(history.getByRole('button', { name: /Later/ })).toBeDisabled();

    // Step back: the Army is still in Liverpool, and the arrow shows the Move that worked.
    await history.getByRole('button', { name: /Earlier/ }).click();
    await expect(history).toContainText('Viewing Spring 1901, orders (past)');
    await expect(page.locator('g[data-unit="lvp"][data-nation="england"]')).toBeVisible();
    const arrow = page.locator('path[data-mark="move"][data-from="lvp"][data-to="yor"]');
    await expect(arrow).toHaveAttribute('data-failed', 'false');
    await expect(history.getByRole('button', { name: /Earlier/ })).toBeDisabled();

    await openTab(page, 'Game');
    await expect(page.getByRole('region', { name: 'Results' })).toContainText(
      /lvp.*yor.*succeeded/i,
    );

    // Step forward and back to now: the arrows are gone and the Army has moved.
    await openTab(page, 'Map');
    await history.getByRole('button', { name: /Later/ }).click();
    await expect(history).toContainText('Viewing Autumn 1901, orders');
    await expect(page.locator('path[data-mark]')).toHaveCount(0);
    await expect(page.locator('g[data-unit="yor"][data-nation="england"]')).toBeVisible();
  }
});
