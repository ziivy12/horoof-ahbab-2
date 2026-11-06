import {defineConfig} from '@playwright/test';

const remote = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: [['list'], ['html', {open: 'never'}]],
  use: {baseURL: remote ?? 'http://127.0.0.1:3100', trace: 'retain-on-failure', locale: 'ar'},
  ...(remote ? {} : {webServer: {
    command: 'npx tsx tests/e2e/server.ts',
    url: 'http://127.0.0.1:3100/api/health',
    reuseExistingServer: false,
    timeout: 60_000
  }})
});
