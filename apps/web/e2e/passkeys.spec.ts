import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test } from '@playwright/test';
import type { Browser } from '@playwright/test';
import { signUp, testPassword, uniqueUsername } from './support/sign-in';

// Passkeys need HTTPS, which the app server leaves to a proxy (it believes `x-forwarded-proto`).
// This test is that proxy: an HTTPS server on localhost with a certificate made for the run, which
// Chromium is told to trust, in front of the app server. The browser's passkeys are Chromium's
// virtual authenticator (WebAuthn domain of the DevTools protocol).

const upstream = new URL(process.env.BASE_URL ?? 'http://localhost:8080');

function certificate() {
  const dir = mkdtempSync(join(tmpdir(), 'accords-cert-'));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync('openssl', [
    ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
    ...['-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=localhost'],
    ...['-addext', 'subjectAltName=DNS:localhost'],
  ]);
  const publicKey = execFileSync('openssl', ['x509', '-in', cert, '-pubkey', '-noout']);
  const der = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'der'], { input: publicKey });
  const spki = execFileSync('openssl', ['dgst', '-sha256', '-binary'], { input: der });
  return { key: readFileSync(key), cert: readFileSync(cert), spki: spki.toString('base64') };
}

test('a Player adds a passkey on HTTPS, signs in with it and removes it; plain HTTP offers none', async ({
  browser: configured,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop', 'The virtual authenticator runs once');

  const { key, cert, spki } = certificate();
  const proxy = createHttpsServer({ key, cert }, (req, res) => {
    const forwarded = httpRequest(
      {
        host: upstream.hostname,
        port: upstream.port,
        method: req.method,
        path: req.url,
        headers: { ...req.headers, 'x-forwarded-proto': 'https' },
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    forwarded.on('error', () => res.writeHead(502).end());
    req.pipe(forwarded);
  });
  await new Promise<void>((resolve) => proxy.listen(0, 'localhost', resolve));
  const secure = `https://localhost:${(proxy.address() as AddressInfo).port}`;

  const executablePath = process.env.PW_CHROMIUM_PATH;
  const trusting: Browser = await chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    args: [`--ignore-certificate-errors-spki-list=${spki}`],
  });
  try {
    const context = await trusting.newContext({ baseURL: secure });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('WebAuthn.enable');
    const device = {
      protocol: 'ctap2' as const,
      transport: 'internal' as const,
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    };
    await cdp.send('WebAuthn.addVirtualAuthenticator', { options: device });

    const username = uniqueUsername('pk');
    await signUp(page, username);
    await page.getByLabel('Display name').fill('Pia');
    await page.getByRole('button', { name: 'Save name' }).click();
    await page.getByRole('link', { name: 'Security' }).click();
    await expect(page.getByRole('heading', { name: 'Passkeys' })).toBeVisible();
    await expect(page.getByText('You have no passkeys.')).toBeVisible();

    // Adding one needs the password: with none typed, there is no passkey to confirm with yet.
    await page.getByRole('button', { name: 'Add a passkey' }).click();
    await expect(page.getByRole('alert')).toHaveText('Enter your password');
    await page.getByLabel('Password, to add or remove a passkey').fill(testPassword);
    await page.getByRole('button', { name: 'Add a passkey' }).click();
    await expect(
      page.getByRole('list', { name: 'Your passkeys' }).getByRole('listitem'),
    ).toHaveCount(1);

    // Sign out and back in with it, no username or password typed.
    await page.getByRole('button', { name: 'Sign out' }).click();
    await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
    await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible();

    // A second passkey, from a second device, is added by confirming with the first (the password
    // left empty).
    await cdp.send('WebAuthn.addVirtualAuthenticator', {
      options: { ...device, transport: 'usb' as const },
    });
    await page.getByRole('button', { name: 'Add a passkey' }).click();
    await expect(
      page.getByRole('list', { name: 'Your passkeys' }).getByRole('listitem'),
    ).toHaveCount(2);

    // Removing one with the password.
    await page.getByLabel('Password, to add or remove a passkey').fill(testPassword);
    await page.getByRole('button', { name: 'Remove passkey 2' }).click();
    await expect(
      page.getByRole('list', { name: 'Your passkeys' }).getByRole('listitem'),
    ).toHaveCount(1);

    // Over plain HTTP nothing about passkeys is offered.
    const plain = await configured.newContext({ baseURL: upstream.origin });
    const http = await plain.newPage();
    await http.goto('/');
    await expect(http.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await expect(http.getByRole('button', { name: 'Sign in with a passkey' })).toHaveCount(0);
    await http.getByLabel('Username').fill(username);
    await http.getByLabel('Password').fill(testPassword);
    await http.getByRole('button', { name: 'Sign in' }).click();
    await http.getByRole('link', { name: 'Security' }).click();
    await expect(http.getByText('Two-factor is off')).toBeVisible();
    await expect(http.getByRole('heading', { name: 'Passkeys' })).toHaveCount(0);
    await plain.close();
  } finally {
    await trusting.close();
    proxy.close();
  }
});
