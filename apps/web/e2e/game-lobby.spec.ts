import { expect, test } from '@playwright/test';
import { testSignIn, uniqueEmail } from './support/sign-in';

test('a Host creates a Game, a second Player joins by link, and the Host starts it', async ({
  browser,
  baseURL,
}) => {
  const hostPage = await (await browser.newContext()).newPage();
  await testSignIn(hostPage, uniqueEmail('host'), baseURL);
  await hostPage.getByLabel('Display name').fill('Hosta');
  await hostPage.getByRole('button', { name: 'Save name' }).click();

  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Friday Accords');
  await hostPage.getByLabel('Orders Phase length').selectOption({ label: '6 hours' });
  await hostPage.getByLabel('Turkey').check();
  await hostPage.getByRole('button', { name: 'Create Game' }).click();

  await expect(hostPage.getByRole('heading', { name: 'Friday Accords' })).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();
  expect(link).toContain('/join/');
  await expect(hostPage.getByText('Turkey: Computer')).toBeVisible();

  // A friend opens the link while signed out, signs in, and lands on the invite.
  const friendPage = await (await browser.newContext()).newPage();
  const friendEmail = uniqueEmail('friend');
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await expect(friendPage.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  await testSignIn(friendPage, friendEmail, baseURL);
  await friendPage.getByLabel('Display name').fill('Friendo');
  await friendPage.getByRole('button', { name: 'Save name' }).click();
  await expect(friendPage.getByText('Hosta invites you to')).toBeVisible();
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await expect(friendPage.getByRole('heading', { name: 'Friday Accords' })).toBeVisible();
  await expect(friendPage.getByText('Waiting for the Host to start the Game.')).toBeVisible();

  // The Host sees the friend and starts the Game.
  await hostPage.reload();
  await expect(hostPage.getByRole('list', { name: 'Players' }).getByText('Friendo')).toBeVisible();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  // On a phone the Game panel is a tab behind the Map.
  const gameTab = hostPage.getByRole('tab', { name: 'Game' });
  if (await gameTab.isVisible()) await gameTab.click();
  await expect(hostPage.getByText(/Spring 1901, orders Phase/)).toBeVisible();
  await expect(hostPage.getByText(/^You are /)).toBeVisible();
  await expect(hostPage.getByText('Civil Disorder').first()).toBeVisible();

  // It shows in the friend's Games list as in play.
  await friendPage.goto('/');
  await expect(friendPage.getByRole('link', { name: 'Friday Accords' })).toBeVisible();
  await expect(friendPage.getByText('In play')).toBeVisible();
});

test('in a pick Game a Player claims a free Nation', async ({ page, baseURL }) => {
  await testSignIn(page, uniqueEmail('picker'), baseURL);
  await page.getByLabel('Display name').fill('Pat');
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.getByRole('link', { name: 'Create a Game' }).click();
  await page.getByLabel('Game name').fill('Pick one');
  await page.getByLabel('Nations').selectOption('pick');
  await page.getByRole('button', { name: 'Create Game' }).click();
  await page.getByRole('button', { name: 'Claim Austria-Hungary' }).click();
  await expect(page.getByText('Austria-Hungary: Pat (you)')).toBeVisible();
});
