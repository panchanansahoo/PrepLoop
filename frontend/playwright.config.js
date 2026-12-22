import { defineConfig, devices } from '@playwright/test';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';

const e2eEnvFile = resolve(process.cwd(), '.env.e2e.local');
if (existsSync(e2eEnvFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(e2eEnvFile);
}

const port = Number(process.env.PLAYWRIGHT_PORT);
const baseURL = port ? 'http://127.0.0.1:' + port : 'http://localhost:5173';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], ...(process.env.PLAYWRIGHT_CHROME_CHANNEL && { channel: process.env.PLAYWRIGHT_CHROME_CHANNEL }) },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
  ],
  webServer: {
    command: port ? 'npm run dev -- --host 127.0.0.1 --port ' + port + ' --strictPort' : 'npm run dev',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
});
