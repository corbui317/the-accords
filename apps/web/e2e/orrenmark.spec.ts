import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { MapData } from '@accords/engine';
import { signUpNamed } from './support/sign-in';
import { tapProvince } from './support/tap';

const orrenmark = JSON.parse(
  readFileSync(new URL('../../../packages/maps/data/orrenmark.json', import.meta.url), 'utf8'),
) as MapData;

test('a Host creates an Orrenmark Game with Computers, orders a Unit, and the Phase resolves', async ({
  page,
}) => {
  // The new Phase may only show with the 15 second refresh.
  test.setTimeout(60_000);
  await signUpNamed(page, 'Orla');
  await page.getByRole('link', { name: 'Create a Game' }).click();
  await page.getByLabel('Game name').fill('North night');
  await page.getByRole('combobox', { name: 'Map' }).selectOption({ label: 'Orrenmark' });
  await expect(page.getByRole('img', { name: 'Map of Orrenmark' })).toBeVisible();
  await expect(page.getByText('7 Nations')).toBeVisible();
  // Every Nation but Norrholt is a Computer, so the Host is dealt Norrholt.
  for (const nation of orrenmark.nations.filter((n) => n.id !== 'norrholt')) {
    await page.getByLabel(nation.name).check();
  }
  await page.getByRole('button', { name: 'Create Game' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();

  const board = page.getByTestId('board');
  await expect(board.locator('path[data-province]')).toHaveCount(orrenmark.provinces.length);
  await expect(board.locator('g[data-unit]')).toHaveCount(orrenmark.startingUnits.length);

  // The Army in Ulvstead moves to Snaithe, which no other Unit can reach on the first turn.
  await tapProvince(page, 'ulv');
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  // Orders are saved as they change: wait, so that the submission includes this one.
  const saved = page.waitForResponse(
    (r) => r.url().includes('/api/orders') && r.request().method() === 'POST',
  );
  await tapProvince(page, 'sna');
  await expect(page.getByRole('list', { name: 'Orders given' })).toContainText(
    'Army in Ulvstead moves to Snaithe',
  );
  await saved;

  const gameTab = page.getByRole('tab', { name: 'Game' });
  if (await gameTab.isVisible()) await gameTab.click();
  await expect(page.getByText('Spring, Year 1, orders Phase.')).toBeVisible();
  await page.getByRole('button', { name: 'Submit Orders' }).click();
  await expect(page.getByText('Autumn, Year 1, orders Phase.')).toBeVisible({ timeout: 20_000 });

  const mapTab = page.getByRole('tab', { name: 'Map' });
  if (await mapTab.isVisible()) await mapTab.click();
  await expect(board.locator('g[data-unit="sna"]')).toHaveAttribute('data-nation', 'norrholt');
});

test('zooming all the way out shows the whole Orrenmark board at once', async ({ page }) => {
  await signUpNamed(page, 'Wida');
  await page.getByRole('link', { name: 'Create a Game' }).click();
  await page.getByLabel('Game name').fill('Wide view');
  await page.getByRole('combobox', { name: 'Map' }).selectOption({ label: 'Orrenmark' });
  await page.getByRole('button', { name: 'Create Game' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByTestId('board')).toBeVisible();

  const zoomOut = page.getByRole('button', { name: 'Zoom out' });
  await zoomOut.click();
  await zoomOut.click();
  // Nothing is left to scroll to.
  const map = page.getByRole('region', { name: 'Map', exact: true });
  expect(await map.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
  expect(await map.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
});
