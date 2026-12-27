import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { MapData } from '@accords/engine';
import { signUpNamed } from './support/sign-in';

const europe = JSON.parse(
  readFileSync(new URL('../../../packages/maps/data/europe.json', import.meta.url), 'utf8'),
) as MapData;

// A Host alone at the table starts a Game; the other Nations go into Civil Disorder.
async function startedGame(page: Page) {
  await signUpNamed(page, 'Mapper');
  await page.getByRole('link', { name: 'Create a Game' }).click();
  await page.getByLabel('Game name').fill('Board check');
  await page.getByRole('button', { name: 'Create Game' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByTestId('board')).toBeVisible();
}

test('the Game screen draws the starting position with Nation colours from the Map data', async ({
  page,
}, info) => {
  await startedGame(page);
  const board = page.getByTestId('board');

  // One shape per Province.
  await expect(board.locator('path[data-province]')).toHaveCount(europe.provinces.length);

  // 22 Units, each in a starting Province and filled with its Nation's colour.
  await expect(board.locator('g[data-unit]')).toHaveCount(europe.startingUnits.length);
  for (const u of europe.startingUnits) {
    const unit = board.locator(`g[data-unit="${u.province}"]`);
    await expect(unit).toHaveAttribute('data-nation', u.nation);
    await expect(unit).toHaveAttribute('data-type', u.type);
    const color = europe.nations.find((n) => n.id === u.nation)?.color;
    await expect(unit.locator('[data-unit-icon]')).toHaveAttribute('fill', color as string);
  }

  // Supply Center markers: 34, the 22 home centers owned, in their Nation's colour.
  await expect(board.locator('path[data-supply-center]')).toHaveCount(34);
  for (const p of europe.provinces.filter((p) => p.home)) {
    const marker = board.locator(`path[data-supply-center="${p.id}"]`);
    await expect(marker).toHaveAttribute('data-owner', p.home as string);
    const color = europe.nations.find((n) => n.id === p.home)?.color;
    await expect(marker).toHaveAttribute('fill', color as string);
  }
  await expect(board.locator('path[data-supply-center][data-owner=""]')).toHaveCount(12);
  // Unowned centers are a plain printed star: paper fill, not a Nation colour.
  await expect(board.locator('path[data-supply-center][data-owner=""]').first()).toHaveAttribute(
    'fill',
    '#f3ecd8',
  );

  // The printed-board dressing.
  for (const part of ['frame', 'compass-rose', 'title-plate', 'sea-waves']) {
    await expect(board.locator(`[data-board-part="${part}"]`)).toHaveCount(1);
  }

  if (info.project.name === 'phone') {
    // Map with tabs: the Map first, the Game panel behind a tab.
    await expect(page.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('list', { name: 'Seats' })).toBeHidden();
    // The page must fit the phone's width. If anything pokes out (the header did in CI, where the
    // fonts are wider), a mobile browser zooms the whole page out to fit it, which shifts the Map
    // in the screenshot below and made it differ by about 5%.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  } else {
    // Map with a side panel: both at once, no tabs.
    await expect(page.getByRole('tablist')).toBeHidden();
    await expect(page.getByRole('list', { name: 'Seats' })).toBeVisible();
    // Nations are dealt at random, so only the counts are fixed: the Host and six in Civil Disorder.
    await expect(page.getByRole('list', { name: 'Seats' }).getByText(/Civil Disorder/)).toHaveCount(
      6,
    );
  }

  // Labels are hidden (see support/screenshot.css): fonts render differently between machines.
  await expect(page.locator('.board')).toHaveScreenshot('starting-position.png', {
    maxDiffPixelRatio: 0.03,
    stylePath: new URL('./support/screenshot.css', import.meta.url).pathname,
  });
});

test('on a phone the Game tab shows the Nations with their centers and Units', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  await startedGame(page);
  await page.getByRole('tab', { name: 'Game' }).click();
  await expect(page.getByRole('list', { name: 'Seats' })).toBeVisible();
  // Nations are dealt at random: check the Host's own Seat and the six in Civil Disorder.
  const seats = page.getByRole('list', { name: 'Seats' });
  await expect(seats.getByText(/Mapper \(you\)/)).toBeVisible();
  await expect(seats.getByText(/Civil Disorder · \d+ Supply Centers, \d+ Units/)).toHaveCount(6);
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('board')).toBeVisible();
});

test('zoom buttons resize the Map', async ({ page }) => {
  await startedGame(page);
  const board = page.getByTestId('board');
  const before = (await board.boundingBox())?.width ?? 0;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => (await board.boundingBox())?.width ?? 0).toBeGreaterThan(before);
});

test('zooming in from all the way out always shows the Map larger', async ({ page }) => {
  await startedGame(page);
  const board = page.getByTestId('board');
  const height = async () => (await board.boundingBox())?.height ?? 0;
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click();
  const before = await height();
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(height).toBeGreaterThan(before + 1);
});
