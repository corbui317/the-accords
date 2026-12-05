import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { localSupabase } from './support/local-supabase';
import { testSignIn, uniqueEmail } from './support/sign-in';
import { tapProvince } from './support/tap';

type Unit = { nation: string; type: 'army' | 'fleet'; province: string };
type State = Record<string, unknown> & { units: Unit[]; supplyCenters: Record<string, string> };

async function signedInWithName(page: Page, baseURL: string | undefined, name: string) {
  await testSignIn(page, uniqueEmail(name.toLowerCase()), baseURL);
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Save name' }).click();
}

// England (the Host, on `host`) and France (on `friend`) in a started pick-Nation Game.
async function startedGame(browser: import('@playwright/test').Browser, baseURL?: string) {
  const host = await (await browser.newContext()).newPage();
  await signedInWithName(host, baseURL, 'Hostc');
  await host.getByRole('link', { name: 'Create a Game' }).click();
  await host.getByLabel('Game name').fill('Winter night');
  await host.getByLabel('Nations').selectOption('pick');
  await host.getByRole('button', { name: 'Create Game' }).click();
  await host.getByRole('button', { name: 'Claim England' }).click();
  await expect(host.getByText('England: Hostc (you)')).toBeVisible();
  const link = await host.getByLabel('Invite link').inputValue();
  const friend = await (await browser.newContext()).newPage();
  await friend.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signedInWithName(friend, baseURL, 'Friendc');
  await friend.getByRole('button', { name: 'Join Game' }).click();
  await friend.getByRole('button', { name: 'Claim France' }).click();
  await host.getByRole('button', { name: 'Start Game' }).click();
  await expect(host.getByTestId('board')).toBeVisible();
  return { host, friend, gameId: new URL(host.url()).pathname.split('/').pop() as string };
}

// Moves the Game's current Phase to another position (the test stands in for earlier play).
async function setPosition(
  gameId: string,
  kind: 'retreats' | 'adjustments',
  change: (state: State) => Partial<State>,
) {
  const { url, serviceRoleKey } = localSupabase();
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
  };
  const got = await fetch(`${url}/rest/v1/phases?game_id=eq.${gameId}&select=id,state_before`, {
    headers,
  });
  const [phase] = (await got.json()) as { id: string; state_before: State }[];
  if (!phase) throw new Error('No Phase');
  const season = kind === 'adjustments' ? 'winter' : 'autumn';
  const state = { ...phase.state_before, ...change(phase.state_before), phase: kind, season };
  const res = await fetch(`${url}/rest/v1/phases?id=eq.${phase.id}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ kind, season, state_before: state }),
  });
  expect(res.ok).toBe(true);
}

const given = (page: Page) => page.getByRole('list', { name: 'Orders given' });

async function openMapTab(page: Page) {
  const tab = page.getByRole('tab', { name: 'Map' });
  if (await tab.isVisible()) await tab.click();
}

async function zoomOut(page: Page) {
  const out = page.getByRole('button', { name: 'Zoom out' });
  if (await out.isEnabled()) await out.click();
}

test('a Player retreats a dislodged Unit to a legal Province', async ({ browser, baseURL }) => {
  const { host, gameId } = await startedGame(browser, baseURL);
  // France took Liverpool from Wales; England's Army there has to retreat.
  await setPosition(gameId, 'retreats', (s) => ({
    units: [
      ...s.units.filter((u) => !(u.nation === 'england' && u.province === 'lvp')),
      { nation: 'france', type: 'army', province: 'lvp' },
    ],
    dislodged: [{ unit: { nation: 'england', type: 'army', province: 'lvp' }, from: 'wal' }],
  }));
  await host.reload();
  await openMapTab(host);
  await zoomOut(host);
  await expect(host.locator('[data-dislodged="lvp"]')).toBeVisible();

  await tapProvince(host, 'lvp');
  await expect(host.getByRole('group', { name: 'Choose an Order' })).toContainText('Liverpool');
  await host.getByRole('button', { name: 'Retreat', exact: true }).click();
  // Only Provinces the engine allows are offered: not Wales (where the attacker came from),
  // not occupied Edinburgh.
  await expect(host.locator('path[data-highlight="target"][data-province="yor"]')).toHaveCount(1);
  await expect(host.locator('path[data-highlight="target"][data-province="wal"]')).toHaveCount(0);
  await expect(host.locator('path[data-highlight="target"][data-province="edi"]')).toHaveCount(0);
  await tapProvince(host, 'yor');
  await expect(given(host)).toContainText('Army in Liverpool retreats to Yorkshire');

  // The choice is saved on the server.
  await host.reload();
  await expect(given(host)).toContainText('Army in Liverpool retreats to Yorkshire');
});

test('a Player builds an Army or Fleet on a highlighted home Supply Center', async ({
  browser,
  baseURL,
}) => {
  const { host, friend, gameId } = await startedGame(browser, baseURL);
  // England has three Supply Centers and two Units, and Liverpool is free: one build.
  await setPosition(gameId, 'adjustments', (s) => ({
    units: s.units.filter((u) => !(u.nation === 'england' && u.province === 'lvp')),
  }));
  await host.reload();
  await openMapTab(host);
  await zoomOut(host);
  await expect(host.getByText(/You may build 1 Unit/)).toBeVisible();
  await expect(host.locator('path[data-highlight="target"]')).toHaveCount(1);
  await expect(host.locator('path[data-highlight="target"][data-province="lvp"]')).toHaveCount(1);

  await tapProvince(host, 'lvp');
  const choices = host.getByRole('group', { name: 'Build here' });
  await expect(choices.getByRole('button')).toHaveCount(3); // Army, Fleet, Cancel
  await choices.getByRole('button', { name: 'Build a Fleet in Liverpool' }).click();
  await expect(given(host)).toContainText('Build a Fleet in Liverpool');

  // Change of mind: clear it and build an Army instead.
  await given(host).getByRole('button', { name: 'Clear' }).click();
  await tapProvince(host, 'lvp');
  await host.getByRole('button', { name: 'Build an Army in Liverpool' }).click();
  await expect(given(host)).toContainText('Build an Army in Liverpool');
  await expect(given(host).getByRole('listitem')).toHaveCount(1);

  // France has nothing to build or disband.
  await friend.reload();
  await openMapTab(friend);
  await expect(friend.getByText('You have nothing to order this Phase.')).toBeVisible();
});

test('a Player over their Supply Centers chooses a Unit to disband', async ({
  browser,
  baseURL,
}) => {
  const { friend, gameId } = await startedGame(browser, baseURL);
  // France has four Units and three Supply Centers.
  await setPosition(gameId, 'adjustments', (s) => ({
    units: [...s.units, { nation: 'france', type: 'army', province: 'bur' }],
  }));
  await friend.reload();
  await openMapTab(friend);
  await zoomOut(friend);
  await expect(friend.getByText(/You must disband 1 Unit/)).toBeVisible();

  await tapProvince(friend, 'bur');
  await expect(friend.getByRole('group', { name: 'Choose an Order' })).toContainText('Burgundy');
  await friend.getByRole('button', { name: 'Disband', exact: true }).click();
  await expect(given(friend)).toContainText('Army in Burgundy disbands');

  // The surplus is covered: no other Unit can be picked now.
  await tapProvince(friend, 'par');
  await expect(friend.getByRole('group', { name: 'Choose an Order' })).toHaveCount(0);
  await friend.reload();
  await expect(given(friend)).toContainText('Army in Burgundy disbands');
});
