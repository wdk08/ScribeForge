import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/scribeforge/emulator',
  testMatch: '*.spec.js',
  workers: 1,
  timeout: 60000,
  use: { baseURL: 'http://localhost:4276', channel: 'chrome', screenshot: 'only-on-failure', viewport: { width: 1440, height: 1000 } },
  webServer: {
    command: 'npm run dev:browser',
    env: { PORT: '4276', SCRIBEFORGE_TEST_MODE: 'true', SCRIBEFORGE_EMULATOR_PORT_OFFSET: '5000' },
    url: 'http://localhost:4276',
  },
});
