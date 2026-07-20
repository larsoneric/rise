import { defineConfig, devices } from "@playwright/test";

// The webServer script provisions a throwaway SQLite DB (migrate deploy) and
// starts the real Fastify server serving the built SPA (architecture.md §9).
export default defineConfig({
  testDir: ".",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3100",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-chrome", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: "node scripts/start-server.mjs",
    url: "http://localhost:3100/api/health",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
