import { defineConfig, devices } from '@playwright/test';

/**
 * Tests E2E des 4 parcours critiques de RealWorld Conduit.
 * L'application doit tourner (docker compose up -d) : front sur :4200, API sur :3000.
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI, // interdit un test.only oublié en CI
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 30_000,
  expect: { timeout: 7_000 },

  reporter: [
    ['list'],
    ['html', { outputFolder: 'reports/playwright', open: 'never' }],
    ['junit', { outputFile: 'reports/playwright-junit.xml' }],
  ],

  use: {
    baseURL: process.env.BASE_URL ?? 'http://localhost:4200',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  outputDir: 'test-results',

  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
