import { createClient } from '@supabase/supabase-js';
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { testSignIn, uniqueEmail } from './support/sign-in';
import { localSupabase } from './support/local-supabase';

async function signedInWithName(page: Page, baseURL: string | undefined, name: string) {
  await testSignIn(page, uniqueEmail(name.toLowerCase()), baseURL);
  await page.getByLabel('Display name').fill(name);
  await page.getByRole('button', { name: 'Save name' }).click();
}

async function openGameTab(page: Page) {
  const tab = page.getByRole('tab', { name: 'Game' });
  if (await tab.isVisible()) await tab.click();
}

// Plays a Phase out as the scheduled job would once its Deadline has passed.
async function resolveCurrentPhase(gameName: string) {
  const { url, serviceRoleKey } = localSupabase();
  const admin = createClient(url, serviceRoleKey, { auth: { persistSession: false } });
  const { data: game } = await admin
    .from('games')
    .select('current_phase_id')
    .eq('name', gameName)
    .single();
  const phaseId = game?.current_phase_id as string;
  await admin
    .from('phases')
    .update({ deadline: new Date(Date.now() - 1000).toISOString() })
    .eq('id', phaseId);
  await fetch(`${url}/functions/v1/resolve-phases`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${serviceRoleKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ phase_id: phaseId }),
  });
  await expect
    .poll(async () => {
      const { data } = await admin.from('games').select('current_phase_id').eq('name', gameName);
      return data?.[0]?.current_phase_id !== phaseId;
    })
    .toBe(true);
}

test('the Host pauses, is prompted about a Player who missed twice, and hands the Nation on', async ({
  browser,
  baseURL,
}) => {
  const gameName = `Host tools ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const hostPage = await (await browser.newContext()).newPage();
  await signedInWithName(hostPage, baseURL, 'Hostt');
  await hostPage.getByRole('link', { name: 'Create a Game' }).click();
  await hostPage.getByLabel('Game name').fill(gameName);
  await hostPage.getByLabel('Nations').selectOption('pick');
  await hostPage.getByRole('button', { name: 'Create Game' }).click();
  await hostPage.getByRole('button', { name: 'Claim England' }).click();
  await expect(hostPage.getByText('England: Hostt (you)')).toBeVisible();
  const link = await hostPage.getByLabel('Invite link').inputValue();

  const friendPage = await (await browser.newContext()).newPage();
  await friendPage.goto(new URL(new URL(link).pathname, baseURL).toString());
  await signedInWithName(friendPage, baseURL, 'Friendt');
  await friendPage.getByRole('button', { name: 'Join Game' }).click();
  await friendPage.getByRole('button', { name: 'Claim France' }).click();
  await hostPage.getByRole('button', { name: 'Start Game' }).click();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  await openGameTab(hostPage);

  // Only the Host sees Host tools.
  await expect(friendPage.getByTestId('board')).toBeVisible();
  await openGameTab(friendPage);
  await expect(friendPage.getByRole('region', { name: 'Host tools' })).toHaveCount(0);
  await expect(hostPage.getByRole('region', { name: 'Host tools' })).toBeVisible();

  // Pause and resume.
  await hostPage.getByRole('button', { name: 'Pause Game' }).click();
  await expect(hostPage.getByText('The Game is paused.')).toBeVisible();
  await expect(friendPage.getByText('The Game is paused.')).toBeVisible({ timeout: 20_000 });
  await hostPage.getByRole('button', { name: 'Resume Game' }).click();
  await expect(hostPage.getByRole('button', { name: 'Pause Game' })).toBeVisible();

  // Nobody has missed anything yet; France misses two Phases in a row.
  await expect(hostPage.getByRole('list', { name: 'Missed Orders' })).toHaveCount(0);
  await resolveCurrentPhase(gameName);
  await resolveCurrentPhase(gameName);
  await hostPage.reload();
  await expect(hostPage.getByTestId('board')).toBeVisible();
  await openGameTab(hostPage);
  const prompt = hostPage.getByRole('list', { name: 'Missed Orders' });
  await expect(prompt).toContainText('France (Friendt) has missed 2 Phases in a row.');
  // The Host's own Seat is never prompted about.
  await expect(prompt).not.toContainText('England');

  await hostPage.getByRole('button', { name: 'Hand France to a new Player' }).click();
  const seatLink = await hostPage.getByLabel('Invite link for France').inputValue();

  // The old Player has lost the Game.
  await friendPage.reload();
  await expect(friendPage.getByRole('heading', { name: 'Game not found' })).toBeVisible();

  // The new Player opens the link and lands on France's Orders screen.
  const newPage = await (await browser.newContext()).newPage();
  await newPage.goto(new URL(new URL(seatLink).pathname, baseURL).toString());
  await signedInWithName(newPage, baseURL, 'Newbie');
  await expect(newPage.getByText(/invites you to take over/)).toContainText('France');
  await newPage.getByRole('button', { name: 'Take over France' }).click();
  await expect(newPage.getByTestId('board')).toBeVisible();
  await openGameTab(newPage);
  await expect(newPage.getByText('You are France.')).toBeVisible();
  await expect(newPage.getByRole('button', { name: 'Submit Orders' })).toBeVisible();
});
