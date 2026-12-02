import { defineConfig } from '@playwright/test';

if (!process.env.DEPLOYMENT_URL) throw new Error('Set DEPLOYMENT_URL to the deployed application origin.');

export default defineConfig({
  testDir: './tests-deployment',
  workers: 1,
  use: { baseURL: process.env.DEPLOYMENT_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { browserName: 'chromium', channel: process.env.PLAYWRIGHT_CHANNEL } }],
});
