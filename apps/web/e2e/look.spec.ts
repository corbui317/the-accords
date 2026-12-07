import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { signUpNamed } from './support/sign-in';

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
      getComputedStyle(document.querySelector('main')!).backgroundImage,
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
