import { defineConfig, devices } from '@playwright/test';
import { localSupabase } from './e2e/support/local-supabase';

const supabase = localSupabase();
const executablePath = process.env.PW_CHROMIUM_PATH;
const launchOptions = executablePath ? { executablePath } : {};
const port = 4173;

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: { baseURL: `http://localhost:${port}`, trace: 'off' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], launchOptions } },
    { name: 'phone', use: { ...devices['Pixel 7'], launchOptions } },
  ],
  webServer: {
    command: `npm run build && npm run preview`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      VITE_SUPABASE_URL: supabase.url,
      VITE_SUPABASE_ANON_KEY: supabase.anonKey,
      // A public key only (its private half was thrown away): the e2e tests never send real pushes.
      VITE_VAPID_PUBLIC_KEY:
        'BMJMqwjp-Er0QPzcsiPH-f6NaAyFP3tFHc2xSp3ZhKfrbDmbl6C7mExXVCPBpGasaydeX5rstqscn5KmEMWwG8c',
    },
  },
});
