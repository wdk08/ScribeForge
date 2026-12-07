import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests/scribeforge/hosting',
  use: { baseURL: 'http://localhost:4277/', channel: 'chrome' },
  webServer: {
    command: 'npm exec vite -- preview --host 127.0.0.1 --port 4277 --strictPort',
    env: { SCRIBEFORGE_HOSTING_BUILD: 'true' },
    url: 'http://localhost:4277/',
  },
});
