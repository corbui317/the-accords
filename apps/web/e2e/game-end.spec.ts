import { expect, test } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { localSupabase } from './support/local-supabase';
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

async function openMapTab(page: Page) {
  const tab = page.getByRole('tab', { name: 'Map' });
  if (await tab.isVisible()) await tab.click();
}

// England (Host) and France in a started pick-Nation Game.
async function startedGame(browser: Browser, baseURL: string | undefined, name: string) {
  const host = await (await browser.newContext()).newPage();
  await signedInWithName(host, baseURL, 'Hostd');
  await host.getByRole('link', { name: 'Create a Game' }).click();
  await host.getByLabel('Game name').fill(name);
  await host.getByLabel('Nations').selectOption('pick');
  await host.getByRole('button', { name: 'Create Game' }).click();
  await host.getByRole('button', { name: 'Claim England' }).click();
  await expect(host.getByText('England: Hostd (you)')).toBeVisible();
  const link = await host.getByLabel('Invite link').inputValue();
  const friend = await (await browser.newContext()).newPage();
  await friend.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signedInWithName(friend, baseURL, 'Friendd');
  await friend.getByRole('button', { name: 'Join Game' }).click();
  await friend.getByRole('button', { name: 'Claim France' }).click();
  await host.getByRole('button', { name: 'Start Game' }).click();
  for (const page of [host, friend]) await expect(page.getByTestId('board')).toBeVisible();
  return { host, friend, gameId: new URL(host.url()).pathname.split('/').pop() as string };
}

const service = () => {
  const { url, serviceRoleKey } = localSupabase();
  return {
    url,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
    },
  };
};

test('a Solo Victory ends the Game and both Players see the winner and the final Map', async ({
  browser,
  baseURL,
}) => {
  const { host, friend, gameId } = await startedGame(browser, baseURL, `Solo ${Date.now()}`);
  // England holds 18 Supply Centers going into Autumn: resolving the Phase wins outright.
  const { url, headers } = service();
  const got = await fetch(`${url}/rest/v1/phases?game_id=eq.${gameId}&select=id,state_before`, {
    headers,
  });
  const [phase] = (await got.json()) as {
    id: string;
    state_before: { supplyCenters: Record<string, string>; units: { nation: string }[] };
  }[];
  const centers = Object.keys(phase!.state_before.supplyCenters);
  const state = {
    ...phase!.state_before,
    season: 'autumn',
    units: phase!.state_before.units.filter((u) => u.nation === 'england'),
    supplyCenters: Object.fromEntries(
      centers.map((c, i) => [c, i < 18 ? 'england' : phase!.state_before.supplyCenters[c]]),
    ),
  };
  const patch = await fetch(`${url}/rest/v1/phases?id=eq.${phase!.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ season: 'autumn', state_before: state }),
  });
  expect(patch.ok).toBe(true);
  await host.reload();
  await expect(host.getByTestId('board')).toBeVisible();
  await openGameTab(host);
  await host.getByRole('button', { name: 'Submit Orders' }).click();
  // France has no Units left, so England submitting is enough to resolve the Phase.

  for (const page of [host, friend]) {
    const over = page.getByRole('region', { name: 'Game over' });
    await expect(over).toContainText('Solo Victory: England wins', { timeout: 20_000 });
    await expect(page.getByText('Finished', { exact: false }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit Orders' })).toHaveCount(0);
    await openMapTab(page);
    await expect(page.getByTestId('board')).toBeVisible();

    // History ends with the final position, labelled apart from the Phase that won the Game.
    const history = page.getByRole('navigation', { name: 'History' });
    await expect(history).toContainText('Viewing Final position');
    await history.getByRole('button', { name: /Earlier/ }).click();
    await expect(history).toContainText(/Viewing Autumn 1901, orders \(past\)/);
  }
});

test('every Nation voting yes to a Draw ends the Game', async ({ browser, baseURL }) => {
  const { host, friend } = await startedGame(browser, baseURL, `Draw ${Date.now()}`);
  await openGameTab(host);
  await host.getByRole('button', { name: 'Propose a Draw' }).click();
  await expect(host.getByRole('list', { name: 'Draw votes' })).toContainText('England: yes');
  await expect(host.getByRole('region', { name: 'Game over' })).toHaveCount(0);

  await friend.reload();
  await expect(friend.getByTestId('board')).toBeVisible();
  await openGameTab(friend);
  await friend.getByRole('button', { name: 'Vote yes to a Draw' }).click();

  for (const page of [host, friend]) {
    await expect(page.getByRole('region', { name: 'Game over' })).toContainText(
      'The Game ended in a Draw',
      { timeout: 20_000 },
    );
    await openMapTab(page);
    await expect(page.getByTestId('board')).toBeVisible();
  }
});
