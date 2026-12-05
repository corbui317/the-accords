import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import type { MapData } from '@accords/engine';
import { testSignIn, uniqueEmail } from './support/sign-in';

const europe = JSON.parse(
  readFileSync(new URL('../../../packages/maps/data/europe.json', import.meta.url), 'utf8'),
) as MapData;

// A Host alone at the table starts a Game; the other Nations go into Civil Disorder.
async function startedGame(page: Page, baseURL: string | undefined) {
  await testSignIn(page, uniqueEmail('board'), baseURL);
  await page.getByLabel('Display name').fill('Mapper');
  await page.getByRole('button', { name: 'Save name' }).click();
  await page.getByRole('link', { name: 'Create a Game' }).click();
  await page.getByLabel('Game name').fill('Board check');
  await page.getByRole('button', { name: 'Create Game' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByTestId('board')).toBeVisible();
}

test('the Game screen draws the starting position with Nation colours from the Map data', async ({
  page,
  baseURL,
}, info) => {
  await startedGame(page, baseURL);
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
    await expect(unit.locator('> :first-child')).toHaveAttribute('fill', color as string);
  }

  // Supply Center markers: 34, the 22 home centers owned, in their Nation's colour.
  await expect(board.locator('circle[data-supply-center]')).toHaveCount(34);
  for (const p of europe.provinces.filter((p) => p.home)) {
    const marker = board.locator(`circle[data-supply-center="${p.id}"]`);
    await expect(marker).toHaveAttribute('data-owner', p.home as string);
    const color = europe.nations.find((n) => n.id === p.home)?.color;
    await expect(marker).toHaveAttribute('fill', color as string);
  }
  await expect(board.locator('circle[data-supply-center][data-owner=""]')).toHaveCount(12);

  if (info.project.name === 'phone') {
    // Map with tabs: the Map first, the Game panel behind a tab.
    await expect(page.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('list', { name: 'Seats' })).toBeHidden();
  } else {
    // Map with a side panel: both at once, no tabs.
    await expect(page.getByRole('tablist')).toBeHidden();
    await expect(page.getByRole('list', { name: 'Seats' })).toBeVisible();
    // Nations are dealt at random, so only the counts are fixed: the Host and six in Civil Disorder.
    await expect(page.getByRole('list', { name: 'Seats' }).getByText(/Civil Disorder/)).toHaveCount(
      6,
    );
  }

  console.log('OVF', JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > 412.5 && !e.closest('svg')).slice(0, 12).map((e) => [e.tagName, e.className && String(e.className), Math.round(e.getBoundingClientRect().right), (e.textContent ?? '').slice(0, 40)]))));
  console.log('DBG', info.project.name, JSON.stringify(await page.evaluate(() => { const s = document.querySelector('.board-scroll') as HTMLElement; const b = document.querySelector('.board') as HTMLElement; return { st: s.scrollTop, sl: s.scrollLeft, sh: s.scrollHeight, ch: s.clientHeight, cw: s.clientWidth, sw: s.scrollWidth, y: window.scrollY, bt: b.getBoundingClientRect().top, bh: b.getBoundingClientRect().height, iw: innerWidth, ih: innerHeight, dpr: devicePixelRatio, vv: [visualViewport?.offsetTop, visualViewport?.height] }; })));
  // Labels are hidden (see support/screenshot.css): fonts render differently between machines.
  await expect(page.locator('.board')).toHaveScreenshot('starting-position.png', {
    maxDiffPixelRatio: 0.03,
    stylePath: new URL('./support/screenshot.css', import.meta.url).pathname,
  });
});

test('on a phone the Game tab shows the Nations with their centers and Units', async ({
  page,
  baseURL,
}, info) => {
  test.skip(info.project.name !== 'phone', 'phone only');
  await startedGame(page, baseURL);
  await page.getByRole('tab', { name: 'Game' }).click();
  await expect(page.getByRole('list', { name: 'Seats' })).toBeVisible();
  // Nations are dealt at random: check the Host's own Seat and the six in Civil Disorder.
  const seats = page.getByRole('list', { name: 'Seats' });
  await expect(seats.getByText(/Mapper \(you\)/)).toBeVisible();
  await expect(seats.getByText(/Civil Disorder · \d+ Supply Centers, \d+ Units/)).toHaveCount(6);
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('board')).toBeVisible();
});

test('zoom buttons resize the Map', async ({ page, baseURL }) => {
  await startedGame(page, baseURL);
  const board = page.getByTestId('board');
  const before = (await board.boundingBox())?.width ?? 0;
  await page.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => (await board.boundingBox())?.width ?? 0).toBeGreaterThan(before);
});
