import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signUpNamed } from './support/sign-in';

// On a phone Channels is a tab behind the Map; on a desktop it sits beside it.
async function openChannels(page: Page) {
  const tab = page.getByRole('tab', { name: 'Channels' });
  const region = page.getByRole('region', { name: 'Channels' });
  await expect(tab.or(region)).toBeVisible();
  if (await tab.isVisible()) await tab.click();
  return region;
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

  // Muting a Channel is kept.
  await host.getByLabel('Mute notifications for this Channel').check();
  await hostPage.reload();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  const again = await openChannels(hostPage);
  await again.getByRole('button', { name: 'Everyone' }).click();
  await expect(again.getByLabel('Mute notifications for this Channel')).toBeChecked();
  await again.getByLabel('Mute notifications for this Channel').uncheck();
  await host.getByLabel('Write a message').fill('Greetings, all');
  await host.getByRole('button', { name: 'Send' }).click();
  await friend.getByRole('button', { name: 'Everyone' }).click();
  await expect(friend.getByRole('list', { name: 'Messages' })).toContainText('Greetings, all');
  await expect(friend.getByRole('list', { name: 'Messages' })).not.toContainText('Agreed.');
});

test('a group Channel shows unread counts that update live and clear on reading', async ({
  browser,
  baseURL,
}) => {
  const hostPage = await (await browser.newContext()).newPage();
  await signUpNamed(hostPage, 'Hosta');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Council');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hosta (you)')).toBeVisible();
  const link = new URL(
    new URL(await hostPage.getByLabel('Invite link').inputValue()).pathname,
    baseURL!,
  );

  const joined: Page[] = [];
  for (const [name, nation] of [
    ['Friendo', 'France'],
    ['Third', 'Germany'],
  ] as const) {
    const page = await (await browser.newContext()).newPage();
    await page.goto(link.toString());
    await signUpNamed(page, name);
    await page.getByRole('button', { name: 'Join Game' }).click();
    await page.getByRole('button', { name: `Claim ${nation}` }).click();
    joined.push(page);
  }
  const [friendPage, thirdPage] = joined as [Page, Page];
  await hostPage.getByRole('button', { name: 'Start Game' }).click();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  await friendPage.reload();
  await expect(friendPage.getByTestId('board')).toBeVisible();
  await thirdPage.reload();
  await expect(thirdPage.getByTestId('board')).toBeVisible();

  // England has already written (to an empty Seat), so the group is made in a Game with messages.
  const host = await openChannels(hostPage);
  await host.getByRole('button', { name: /Austria/ }).click();
  await host.getByLabel('Write a message').fill('Before the group');
  await host.getByRole('button', { name: 'Send' }).click();
  await expect(host.getByRole('list', { name: 'Messages' })).toContainText('Before the group');

  // England makes a group with France and Germany and writes in it.
  await host.getByRole('button', { name: 'New group' }).click();
  await host.getByLabel('France').check();
  await host.getByLabel('Germany').check();
  await host.getByLabel('Group name').fill('Triple');
  await host.getByRole('button', { name: 'Create group' }).click();
  await expect(host.getByRole('heading', { name: 'Group: Triple' })).toBeVisible();
  await host.getByLabel('Write a message').fill('Council of three');
  await host.getByRole('button', { name: 'Send' }).click();
  await expect(host.getByRole('list', { name: 'Messages' })).toContainText('Council of three');
  // The writer has nothing unread.
  await expect(host.getByLabel(/\d+ unread/)).toHaveCount(0);

  // France, looking at the Map, sees the count arrive on its own: on the tab on a phone.
  const tab = friendPage.getByRole('tab', { name: /Channels/ });
  const friend = friendPage.getByRole('region', { name: 'Channels' });
  if (await tab.isVisible()) {
    await expect(tab.getByLabel('1 unread')).toBeVisible();
  } else {
    await expect(
      friend.getByRole('button', { name: /Triple/ }).getByLabel('1 unread'),
    ).toBeVisible();
  }

  // The Games list shows it too.
  await thirdPage.goto('/');
  await expect(thirdPage.getByRole('list', { name: 'Games' }).getByLabel('1 unread')).toBeVisible();

  // Reading the Channel clears the count everywhere it was shown.
  await openChannels(friendPage);
  await friend.getByRole('button', { name: /Triple/ }).click();
  await expect(friend.getByRole('list', { name: 'Messages' })).toContainText('Council of three');
  await expect(friend.getByLabel(/\d+ unread/)).toHaveCount(0);
  if (await tab.isVisible()) await expect(tab.getByLabel(/\d+ unread/)).toHaveCount(0);

  // A second message counts again; Germany, who has not read, now has two.
  await host.getByLabel('Write a message').fill('Second word');
  await host.getByRole('button', { name: 'Send' }).click();
  await thirdPage.reload();
  await expect(thirdPage.getByRole('list', { name: 'Games' }).getByLabel('2 unread')).toBeVisible();
  await thirdPage.getByRole('link', { name: 'Council' }).click();
  await openChannels(thirdPage);
  await thirdPage
    .getByRole('region', { name: 'Channels' })
    .getByRole('button', { name: /Triple/ })
    .click();
  await thirdPage.goto('/');
  await expect(thirdPage.getByRole('link', { name: 'Council' })).toBeVisible();
  await expect(thirdPage.getByRole('list', { name: 'Games' }).getByLabel(/\d+ unread/)).toHaveCount(
    0,
  );
});
