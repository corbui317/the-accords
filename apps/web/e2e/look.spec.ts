import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signUp, signUpNamed, uniqueUsername } from './support/sign-in';

async function startedGame(page: Page) {
  await signUpNamed(page, 'Looker');
  await page.getByRole('link', { name: 'Create a Game' }).click();
  await page.getByLabel('Game name').fill('Look check');
  await page.getByRole('button', { name: 'Create Game' }).click();
  await page.getByRole('button', { name: 'Start Game' }).click();
  await expect(page.getByTestId('board')).toBeVisible();
}

test('the Game screen shows a paper panel on a table, with fonts served by the app', async ({
  page,
}) => {
  const outside: string[] = [];
  page.on('request', (r) => {
    if (!r.url().startsWith('http://localhost') && !r.url().startsWith('data:')) {
      outside.push(r.url());
    }
  });
  await startedGame(page);

  const panel = page.getByRole('region', { name: 'Your Orders' });
  await expect(panel).toBeVisible();
  // The panel's own text is masked: only the paper, its edge and its shadow are compared.
  await expect(panel).toHaveScreenshot('paper-panel.png', {
    maxDiffPixelRatio: 0.03,
    mask: [panel.locator('> *')],
  });

  const fonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [
      document.fonts.check("700 1em 'Alegreya'"),
      document.fonts.check("1em 'Alegreya Sans'"),
      getComputedStyle(document.body).backgroundImage,
    ];
  });
  expect(fonts[0] && fonts[1]).toBe(true);
  expect(fonts[2]).toContain('url(');
  expect(outside).toEqual([]);
});

test('the app looks the same with the device in dark mode', async ({ page }) => {
  await startedGame(page);
  const look = () =>
    page.evaluate(() => {
      const panel = document.querySelector('.order-panel')!;
      return [
        getComputedStyle(document.body).backgroundColor,
        getComputedStyle(panel).backgroundColor,
        getComputedStyle(document.documentElement).colorScheme,
      ];
    });
  const light = await look();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await look()).toEqual(light);
  expect(light[2]).toBe('light');
});

const surfaces = [
  ['Dark wood', 'wood'],
  ['Green felt', 'felt'],
  ['Brown cardboard', 'cardboard'],
] as const;

test('a Player picks the table surface in Settings and it stays after a reload', async ({
  page,
}) => {
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`);
  });
  await signUpNamed(page, 'Setter');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Display' })).toBeVisible();
  const root = page.locator('html');
  const table = () => page.locator('body').evaluate((m) => getComputedStyle(m).backgroundImage);

  await expect(page.getByRole('radio', { name: 'Dark wood' })).toBeChecked();
  const seen = new Set<string>();
  sent.length = 0;
  for (const [label, value] of surfaces) {
    await page.getByRole('radio', { name: label }).check();
    await expect(root).toHaveAttribute('data-table', value);
    seen.add(await table());
    await expect(page.getByRole('main')).toHaveScreenshot(`table-${value}.png`, {
      maxDiffPixelRatio: 0.03,
      mask: [page.getByRole('main').locator('> *')],
    });
  }
  expect(seen.size).toBe(3);

  await page.getByRole('radio', { name: 'Green felt' }).check();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Green felt' })).toBeChecked();
  await expect(root).toHaveAttribute('data-table', 'felt');
  // The choice lives on the device: nothing was sent to the server for it.
  expect(sent).toEqual([]);

  await page.getByRole('link', { name: 'Settings' }).click();
  await page.goto('/new');
  await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
});

test('the sign-in screen is a paper panel on the table', async ({ page }) => {
  await page.goto('/');
  const panel = page.locator('main > .paper');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Username')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Text is masked: the table, the paper and its edge are compared.
  await expect(page).toHaveScreenshot('sign-in.png', {
    maxDiffPixelRatio: 0.03,
    mask: [panel.locator('> *')],
  });
});

test('other screens sit on paper over the table, and the name screen links to Settings', async ({
  page,
}) => {
  await signUp(page, uniqueUsername('naming'));
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('radio', { name: 'Dark wood' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Your display name' })).toBeVisible();
  await page.getByLabel('Display name').fill('Painter');
  await page.getByRole('button', { name: 'Save name' }).click();

  for (const [link, heading] of [
    ['Notifications', 'Notifications'],
    ['Security', 'Security'],
  ] as const) {
    await page.getByRole('link', { name: link }).click();
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await expect(page.locator('main .paper').first()).toBeVisible();
  }
  await page.goto('/new');
  await expect(page.getByRole('heading', { name: 'Create a Game' })).toBeVisible();
  await expect(page.locator('main > .paper', { has: page.getByLabel('Game name') })).toBeVisible();
});
