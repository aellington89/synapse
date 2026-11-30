import { existsSync } from "node:fs";
import { join } from "node:path";

import { defineConfig, devices } from "@playwright/test";

import { assertTestDatabase } from "./tests/support/assert-test-database";

// The test-database guard (AC7), here rather than in a global setup: Playwright starts
// `webServer` before `globalSetup`, so this is the earliest point. It reads app/.env.local
// without overriding what's set, refuses any database but synapse_test before the build starts,
// and the web server inherits the env it checked. It loads the file itself rather than through
// tests/support/load-env.ts, because Playwright compiles this config to CommonJS, where that
// file's `import.meta` is a syntax error.
const LOCAL_ENV = join(__dirname, ".env.local");
if (existsSync(LOCAL_ENV)) process.loadEnvFile(LOCAL_ENV);
assertTestDatabase(process.env, "End-to-end tests");

// Not 3002, the port `npm run dev`, `npm start`, and the synapse-app container bind: a suite
// there would test that server instead of the build under test. Not 3100 either, finance-stack's
// suite (finance-stack/app/playwright.config.ts). Outside CI, `webServer` reuses a server it
// finds on this port, so set E2E_PORT if something else already holds 3102.
const PORT = Number(process.env.E2E_PORT ?? 3102);
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],

  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },

  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],

  // The production build, not `next dev`: an end-to-end gate exercises what ships. `npx next
  // start` rather than `npm start`, whose `-p 3002` a second `-p` would fight, and on loopback
  // only, like everything Synapse publishes before #44. With `output: "standalone"` it warns
  // that standalone wants server.js, then serves the same build: running server.js would need
  // .next/static copied in, which is the Dockerfile's job. Readiness is /api/health, which
  // answers 503 until the database does, so the suite needs Postgres up and migrated.
  webServer: {
    command: `npm run build && npx next start -H 127.0.0.1 -p ${PORT}`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
