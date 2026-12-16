import { defineConfig } from "@playwright/test"

const baseURL = process.env.TEST_BASE ?? "http://localhost:3000"

/**
 * End-to-end tests in a real browser: the installed Microsoft Edge (`channel: "msedge"`),
 * so no browser download is needed. Run on freshly seeded data:
 *
 *   npm run build && npm run start     (or let `webServer` below start it)
 *   npm run test:e2e
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // One flow that writes shared rows: one worker, no retries that would hide a flake.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  expect: { timeout: 20_000 },
  outputDir: "tests/.logs/playwright/results",
  reporter: [["list"], ["html", { outputFolder: "tests/.logs/playwright/report", open: "never" }]],
  use: {
    baseURL,
    channel: "msedge",
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Final states only: no entrance animations or confetti in the way of clicks.
    reducedMotion: "reduce",
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
  },
  webServer: {
    command: "npm run start",
    url: `${baseURL}/api/health`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
})
