import { expect, test } from '@playwright/test';

test('the app can be installed to a home screen', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveCount(1);
  // The service worker takes over the page, which is what makes it installable and lets it show pushes.
  await page.evaluate(() => navigator.serviceWorker.ready);

  const manifest = await (await page.request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/', name: 'The Accords' });
  const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(['192x192', '512x512']));

  // Chromium's own verdict: an empty list means every installability requirement is met.
  // Playwright's browser contexts are always incognito, which Chromium never installs from, so
  // that one reason is expected here.
  const cdp = await context.newCDPSession(page);
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
  expect(installabilityErrors.filter((e) => e.errorId !== 'in-incognito')).toEqual([]);
});
