import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4175';

// Android Chrome and iPhone Safari are where readers are. Safari earns its own engine:
// it never focuses a tapped button, which once left every search result dead on an iPhone
// while Chromium passed.
export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: !!process.env.CI,
  use: { baseURL, timezoneId: 'Europe/Belgrade' },
  projects: [
    {
      name: 'android-chromium',
      use: { ...devices['Pixel 9'], browserName: 'chromium' }
    },
    {
      name: 'iphone-webkit',
      use: { ...devices['iPhone 15'] }
    },
    {
      name: 'ipad-webkit',
      use: { ...devices['iPad Mini'] }
    }
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',
    url: baseURL
  }
});
