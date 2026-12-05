import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { testSignIn, uniqueEmail } from './support/sign-in';

// A real tap on the Map: finds where a Province's marker is on screen, scrolls it into view
// (inside the Map and on the page), and clicks that point with the mouse.
async function tapProvince(page: Page, id: string) {
  const point = await page.evaluate((province) => {
    const path = document.querySelector<SVGPathElement>(`path[data-province="${province}"]`);
    if (!path?.ownerSVGElement) throw new Error(`No Province ${province}`);
    const svg = path.ownerSVGElement;
    const scroller = svg.parentElement as HTMLElement;
    const locate = () => {
      const p = svg.createSVGPoint();
      p.x = Number(path.dataset.tapX);
      p.y = Number(path.dataset.tapY);
      const q = p.matrixTransform(svg.getScreenCTM() as DOMMatrix);
      return { x: q.x, y: q.y };
    };
    let at = locate();
    const box = scroller.getBoundingClientRect();
    scroller.scrollBy(at.x - (box.left + box.width / 2), at.y - (box.top + box.height / 2));
    at = locate();
    if (at.y < 0 || at.y > window.innerHeight) {
      window.scrollBy(0, at.y - window.innerHeight / 2);
      at = locate();
    }
    return at;
  }, id);
  await page.mouse.click(point.x, point.y);
}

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

test('a Player gives a Move, a Support and a Hold by tapping, edits one, and submits', async ({
  browser,
  baseURL,
}) => {
  const hostPage = await (await browser.newContext()).newPage();
  await signedInWithName(hostPage, baseURL, 'Hosta');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill('Orders night');
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hosta (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signedInWithName(friendPage, baseURL, 'Friendo');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();

  await hostPage.getByRole('button', { name: 'Start Game' }).click();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  if (!(await hostPage.getByRole('button', { name: 'Zoom out' }).isDisabled())) {
    await hostPage.getByRole('button', { name: 'Zoom out' }).click();
  }
  const given = hostPage.getByRole('list', { name: 'Orders given' });

  // Move: tap the Army in Liverpool, choose Move, tap Yorkshire.
  await tapProvince(hostPage, 'lvp');
  await expect(hostPage.getByRole('group', { name: 'Choose an Order' })).toContainText('Liverpool');
  await hostPage.getByRole('button', { name: 'Move', exact: true }).click();
  await tapProvince(hostPage, 'yor');
  await expect(given).toContainText('Army in Liverpool moves to Yorkshire');

  // Support: the Fleet in London supports that Move (tap the Army, then where it goes).
  await tapProvince(hostPage, 'lon');
  await hostPage.getByRole('button', { name: 'Support', exact: true }).click();
  await tapProvince(hostPage, 'lvp');
  await tapProvince(hostPage, 'yor');
  await expect(given).toContainText('Fleet in London supports Army in Liverpool into Yorkshire');

  // Hold.
  await tapProvince(hostPage, 'edi');
  await hostPage.getByRole('button', { name: 'Hold', exact: true }).click();
  await expect(given).toContainText('Fleet in Edinburgh holds');
  await expect(given.getByRole('listitem')).toHaveCount(3);

  // Only legal choices are offered: an Army cannot be sent to the sea.
  await tapProvince(hostPage, 'lvp');
  await hostPage.getByRole('button', { name: 'Move', exact: true }).click();
  await expect(hostPage.locator('path[data-highlight="target"][data-kind="sea"]')).toHaveCount(0);
  await expect(hostPage.locator('path[data-highlight="target"]')).not.toHaveCount(0);

  // Edit: send the Army to Wales instead.
  await tapProvince(hostPage, 'wal');
  await expect(given).toContainText('Army in Liverpool moves to Wales');
  await expect(given).not.toContainText('moves to Yorkshire');
  await expect(given.getByRole('listitem')).toHaveCount(3);

  // The Orders are saved on the server: they survive a reload.
  await hostPage.reload();
  await expect(given).toContainText('Army in Liverpool moves to Wales');
  await expect(given.getByRole('listitem')).toHaveCount(3);

  // Submit, then everyone can see who has submitted.
  await openGameTab(hostPage);
  await hostPage.getByRole('button', { name: 'Submit Orders' }).click();
  const englandRow = hostPage.getByRole('list', { name: 'Seats' }).getByRole('listitem').filter({
    hasText: 'England',
  });
  await expect(englandRow).toContainText('Submitted');
  await expect(hostPage.getByRole('button', { name: 'Withdraw submission' })).toBeVisible();

  await friendPage.reload();
  await expect(friendPage.getByTestId('board')).toBeVisible();
  await openGameTab(friendPage);
  const seats = friendPage.getByRole('list', { name: 'Seats' }).getByRole('listitem');
  await expect(seats.filter({ hasText: 'England' })).toContainText('Submitted');
  await expect(seats.filter({ hasText: 'France' })).toContainText('Waiting');
  // The friend sees that England submitted, never what England ordered.
  await openMapTab(friendPage);
  await expect(friendPage.getByRole('list', { name: 'Orders given' })).toContainText(
    'No Orders yet',
  );
  await expect(friendPage.getByText('moves to Wales')).toHaveCount(0);
});
