// @ts-check
import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright E2E configuration.
 *
 * The tests mock all `/api/*` network calls with `page.route()` so the suite
 * runs without a live backend.  Set E2E_BASE_URL to point at a running stack
 * (e.g. http://localhost:3000) when you want to run against a real server —
 * in that case also set E2E_MOCK_API=false to disable the mocks.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
  ],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:3000",
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },

  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "webkit",
      use: { ...devices["Desktop Safari"] },
    },
    // Mobile viewports
    {
      name: "mobile-chrome",
      use: { ...devices["Pixel 5"] },
    },
  ],

  // Spin up the Vite dev server automatically when not in CI
  // (CI pipelines typically `npm run build && npm run preview` separately)
  webServer: process.env.CI
    ? undefined
    : {
        command: "npm run dev",
        url: "http://localhost:3000",
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
