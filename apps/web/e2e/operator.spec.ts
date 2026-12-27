import { execFileSync } from 'node:child_process';
import { expect, test } from '@playwright/test';
import { signUp, testPassword, uniqueUsername } from './support/sign-in';

const root = new URL('../../..', import.meta.url).pathname;

test('the Operator resets a Player, who signs in with the temporary password and must choose a new one', async ({
  browser,
  page,
}, testInfo) => {
  // There is one Operator per server, so two projects running this at once would take the role
  // from each other.
  test.skip(testInfo.project.name !== 'desktop', 'One Operator at a time');

  const player = uniqueUsername('pat');
  const playerContext = await browser.newContext();
  const playerPage = await playerContext.newPage();
  await signUp(playerPage, player);
  await playerPage.getByLabel('Display name').fill('Pat');
  await playerPage.getByRole('button', { name: 'Save name' }).click();
  await expect(playerPage.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  // A Player who is not the Operator has no Operator link.
  await expect(playerPage.getByRole('link', { name: 'Operator' })).toHaveCount(0);

  const operator = uniqueUsername('olly');
  await signUp(page, operator);
  await page.getByLabel('Display name').fill('Olly');
  await page.getByRole('button', { name: 'Save name' }).click();
  execFileSync('docker', ['compose', 'exec', '-T', 'app', 'accords', 'make-operator', operator], {
    cwd: root,
  });
  await page.reload();
  await page.getByRole('link', { name: 'Operator' }).click();
  await expect(page.getByRole('cell', { name: player, exact: true })).toBeVisible();

  // An invite code is shown once, listed as unused, and can be revoked.
  await page.getByRole('button', { name: 'Make an invite code' }).click();
  await expect(page.getByTestId('invite-code')).toHaveText(/^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/);
  const unused = page.getByRole('table', { name: 'Unused invite codes' });
  // (Codes left by earlier runs are listed too: revoke them all.)
  const revoke = unused.getByRole('button', { name: /^Revoke the invite/ });
  await expect(revoke.first()).toBeVisible();
  for (let left = await revoke.count(); left > 0; left--) {
    await revoke.first().click();
    await expect(revoke).toHaveCount(left - 1);
  }
  await expect(page.getByText('No unused invite codes.')).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: `Reset password for ${player}` }).click();
  const temporary = (await page.getByTestId('temporary-password').textContent()) ?? '';
  expect(temporary).not.toBe('');

  // The reset ended the Player's session.
  await playerPage.reload();
  await expect(playerPage.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await playerPage.getByLabel('Username').fill(player);
  await playerPage.getByLabel('Password').fill(testPassword);
  await playerPage.getByRole('button', { name: 'Sign in' }).click();
  await expect(playerPage.getByRole('alert')).toHaveText('Wrong username or password');
  await playerPage.getByLabel('Password').fill(temporary);
  await playerPage.getByRole('button', { name: 'Sign in' }).click();

  await expect(playerPage.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await playerPage.reload();
  await expect(playerPage.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await playerPage.getByLabel('New password').fill('my-new-password');
  await playerPage.getByRole('button', { name: 'Save password' }).click();
  await expect(playerPage.getByRole('heading', { name: 'Your Games' })).toBeVisible();
  await playerContext.close();
});
