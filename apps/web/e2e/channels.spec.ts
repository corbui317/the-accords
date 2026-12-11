import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signUpNamed } from './support/sign-in';

// On a phone Channels is a tab behind the Map; on a desktop it sits beside it.
async function openChannels(page: Page) {
  const tab = page.getByRole('tab', { name: 'Channels' });
  if (await tab.isVisible()) await tab.click();
  return page.getByRole('region', { name: 'Channels' });
}

test('two Players talk in private and in public, live, with Nation and Phase on each message', async ({
  browser,
  baseURL,
}) => {
  const hostPage = await (await browser.newContext()).newPage();
  await signUpNamed(hostPage, 'Hosta');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Parley');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hosta (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signUpNamed(friendPage, 'Friendo');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  await friendPage.reload();
  await expect(friendPage.getByTestId('board')).toBeVisible();

  const host = await openChannels(hostPage);
  const friend = await openChannels(friendPage);

  // England writes privately to France; it arrives without a reload.
  await host.getByRole('button', { name: 'France' }).click();
  await host.getByLabel('Write a message').fill('Shall we keep the Channel quiet?');
  await host.getByRole('button', { name: 'Send' }).click();
  await friend.getByRole('button', { name: 'England' }).click();
  const arrived = friend.getByRole('list', { name: 'Messages' }).getByRole('listitem');
  await expect(arrived).toHaveCount(1);
  await expect(arrived.first()).toContainText('England');
  await expect(arrived.first()).toContainText('Spring 1901, orders');
  await expect(arrived.first()).toContainText('Shall we keep the Channel quiet?');

  // France answers, and England sees it.
  await friend.getByLabel('Write a message').fill('Agreed.');
  await friend.getByRole('button', { name: 'Send' }).click();
  await expect(host.getByRole('list', { name: 'Messages' }).getByRole('listitem')).toHaveCount(2);
  await expect(host.getByRole('list', { name: 'Messages' })).toContainText('Agreed.');

  // The public Channel is a separate conversation.
  await host.getByRole('button', { name: 'Everyone' }).click();
  await expect(host.getByText('No messages yet.')).toBeVisible();
  await host.getByLabel('Write a message').fill('Greetings, all');
  await host.getByRole('button', { name: 'Send' }).click();
  await friend.getByRole('button', { name: 'Everyone' }).click();
  await expect(friend.getByRole('list', { name: 'Messages' })).toContainText('Greetings, all');
  await expect(friend.getByRole('list', { name: 'Messages' })).not.toContainText('Agreed.');
});
