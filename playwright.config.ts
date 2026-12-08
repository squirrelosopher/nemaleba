import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4175';

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL, timezoneId: 'Europe/Belgrade' },
  projects: [{
    name: 'android-chromium',
    use: { ...devices['Pixel 9'], browserName: 'chromium' }
  }],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',
    url: baseURL
  }
});
