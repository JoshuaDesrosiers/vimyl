import { defineConfig, devices } from "@playwright/test";

/**
 * Browser tests for the render backends (and later specs). `pnpm e2e` runs every project;
 * `pnpm e2e --project=msedge` uses an installed Microsoft Edge when Playwright's own browsers
 * are not downloaded (`pnpm exec playwright install` fetches them).
 */
const gpuArgs = ["--ignore-gpu-blocklist", "--enable-unsafe-swiftshader", "--use-angle=swiftshader"];

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  fullyParallel: true,
  reporter: "list",
  timeout: 60_000,
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"], launchOptions: { args: gpuArgs } } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
    { name: "msedge", use: { ...devices["Desktop Edge"], channel: "msedge", launchOptions: { args: gpuArgs } } },
  ],
});
