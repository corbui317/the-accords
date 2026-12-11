import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.PW_CHROMIUM_PATH;
// CI must run the full Chromium build (channel 'chromium'), like the local one: the default
// headless shell renders the Map differently and has no Web Push, which the tests rely on.
const launchOptions = executablePath ? { executablePath } : {};
const channel = executablePath ? {} : { channel: 'chromium' };
// The app as Operators run it: `docker compose up` at the repo root, on port 8080.
const baseURL = process.env.BASE_URL ?? 'http://localhost:8080';

export default defineConfig({
  testDir: './e2e',
  // Runs after webServer is up: the minute timer leaves Phases to the tests (see test/global-setup.ts).
  globalSetup: './test/global-setup.ts',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL, trace: 'off' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], ...channel, launchOptions } },
    { name: 'phone', use: { ...devices['Pixel 7'], ...channel, launchOptions } },
  ],
  // Uses the server already running on baseURL (CI starts it first), or starts it.
  webServer: {
    command: 'docker compose up --build',
    cwd: '../..',
    url: `${baseURL}/api/session`,
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
