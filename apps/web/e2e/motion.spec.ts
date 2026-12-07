import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { tapProvince } from './support/tap';
import { signUpNamed } from './support/sign-in';

async function openTab(page: Page, name: 'Map' | 'Game') {
  const tab = page.getByRole('tab', { name });
  if (await tab.isVisible()) await tab.click();
}

// Austria moves the Army in Vienna to Tyrolia and the one in Budapest into Vienna behind it,
// France sends nothing, the Phase resolves.
async function resolvedWithAMove(
  browser: import('@playwright/test').Browser,
  baseURL: string | undefined,
  reducedMotion: 'reduce' | 'no-preference',
) {
  const hostPage = await (await browser.newContext({ reducedMotion })).newPage();
  await signUpNamed(hostPage, 'Hostm');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Motion night');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim Austria-Hungary' }).click();
  await expect(hostPage.getByText('Austria-Hungary: Hostm (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signUpNamed(friendPage, 'Friendm');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();
  await expect(hostPage.getByTestId('board')).toBeVisible();

  for (const [from, to] of [
    ['vie', 'tyl'],
    ['bud', 'vie'],
  ]) {
    const saved = hostPage.waitForResponse(
      (r) => r.url().includes('/api/orders') && r.request().method() === 'POST',
    );
    await tapProvince(hostPage, from as string);
    await hostPage.getByRole('button', { name: 'Move', exact: true }).click();
    await tapProvince(hostPage, to as string);
    await saved;
  }

  // Tag each Army's drawing with where it started, and note whether any of them animates.
  await hostPage.evaluate(() => {
    const w = window as unknown as { animated: boolean };
    w.animated = false;
    for (const from of ['vie', 'bud']) {
      const army = document.querySelector(`g[data-unit="${from}"][data-nation="austria"]`) as
        (Element & { startedIn?: string }) | null;
      if (!army) throw new Error(`No Army in ${from}`);
      army.startedIn = from;
      army.addEventListener('transitionrun', () => (w.animated = true));
    }
  });

  await openTab(hostPage, 'Game');
  await hostPage.getByRole('button', { name: 'Submit Orders' }).click();
  await expect(friendPage.getByTestId('board')).toBeVisible({ timeout: 20_000 });
  await openTab(friendPage, 'Game');
  await friendPage.getByRole('button', { name: 'Submit Orders' }).click();
  // Watch the Map (on a phone, a hidden tab cannot animate).
  await openTab(hostPage, 'Map');
  await expect(hostPage.getByRole('navigation', { name: 'History' })).toContainText(
    'Viewing Autumn 1901',
    { timeout: 20_000 },
  );
  return hostPage;
}

for (const [mode, slides] of [
  ['no-preference', true],
  ['reduce', false],
] as const) {
  test(`after a Phase resolves, a moved Unit ${slides ? 'slides' : 'jumps (reduce motion on)'}`, async ({
    browser,
    baseURL,
  }) => {
    test.setTimeout(90_000);
    const page = await resolvedWithAMove(browser, baseURL, mode);
    // Each drawing moved with its own Army: Vienna's to Tyrolia, Budapest's into Vienna.
    for (const [now, from] of [
      ['tyl', 'vie'],
      ['vie', 'bud'],
    ]) {
      const army = page.locator(`g[data-unit="${now}"][data-nation="austria"]`);
      await expect(army).toHaveCount(1);
      expect(await army.evaluate((e) => (e as Element & { startedIn?: string }).startedIn)).toBe(
        from,
      );
    }
    const animated = () =>
      page.evaluate(() => (window as unknown as { animated: boolean }).animated);
    if (slides) await expect.poll(animated).toBe(true);
    else {
      // Give a slide time to start if it were going to.
      await page.waitForTimeout(1000);
      expect(await animated()).toBe(false);
    }
  });
}

test('a card lifts while it is pressed, but not with reduce motion on', async ({ browser }) => {
  for (const [reducedMotion, lifts] of [
    ['no-preference', true],
    ['reduce', false],
  ] as const) {
    const page = await (await browser.newContext({ reducedMotion })).newPage();
    await signUpNamed(page, 'Carder');
    await page.getByRole('link', { name: 'Create a Game' }).click();
    await page.getByLabel('Game name').fill('Card night');
    await page.getByRole('button', { name: 'Create Game' }).click();
    await expect(page.getByText('Card night').first()).toBeVisible();
    await page.goto('/');
    const card = page.getByRole('list', { name: 'Games' }).getByRole('listitem').first();
    const box = await card.boundingBox();
    if (!box) throw new Error('No card');
    await page.mouse.move(box.x + 2, box.y + 2);
    await page.mouse.down();
    const lifted = () => card.evaluate((e) => getComputedStyle(e).transform);
    if (lifts) await expect.poll(lifted).toBe('matrix(1, 0, 0, 1, 0, -3)');
    else await expect.poll(lifted).toBe('none');
    await page.mouse.up();
  }
});
