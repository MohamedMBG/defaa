import { defineConfig, devices } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";

/**
 * End-to-end coverage: a real browser, the real API, and a real PostgreSQL.
 *
 * Every other suite in this repository stops at a boundary. The web tests mock
 * the API client; the API integration tests call services directly. Nothing
 * proved that a person can sign in through the browser and have the session
 * cookie carry them to a dossier they created — which is the first thing a
 * cabinet does, and the thing a mock cannot tell you about.
 *
 * The stack is raised here rather than in a script so a failed run still tears
 * it down. Both servers are started from the repository root: the web dev server
 * proxies `/api/v1` to `API_PORT`, which is the same wiring a developer uses, so
 * the test drives the application rather than a bespoke test harness.
 *
 * Prerequisites are the operator's, and there are exactly two: PostgreSQL and
 * Redis reachable per `.env`, and a **dedicated migrated** `DATABASE_URL`. These
 * tests register cabinets and write dossiers; pointing them at the development
 * database mixes fixtures into work you were keeping. See README.md.
 */

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const webPort = Number(process.env.E2E_WEB_PORT ?? 4173);
const apiPort = Number(process.env.E2E_API_PORT ?? 4174);
const baseURL = `http://127.0.0.1:${webPort}`;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "e2e requires DATABASE_URL pointing at a dedicated, migrated test database. See apps/e2e/README.md.",
  );
}

/** What both servers need beyond the ambient environment. */
const serverEnv = {
  NODE_ENV: "development",
  API_PORT: String(apiPort),
  APP_BASE_URL: baseURL,
  AUTH_SESSIONS_ENABLED: "true",
  NATIVE_AUTH_ENABLED: "true",
  SESSION_COOKIE_SECURE: "false",
  SESSION_SECRET: randomBytes(32).toString("hex"),
  LICENSE_ENFORCEMENT_ENABLED: "false",
  // Nothing in these tests reaches the knowledge base, and leaving it on would
  // make the run depend on a third-party API key.
  LEGAL_RESEARCH_ENABLED: "false",
};

export default defineConfig({
  testDir: "./tests",
  // One worker: the suite registers cabinets in a shared database, and a browser
  // plus two Node servers is already the machine's parallelism.
  workers: 1,
  fullyParallel: false,
  // A failing assertion here is a real defect, so a retry must never hide one.
  // CI retries once only because a cold first navigation can exceed the timeout.
  retries: process.env.CI ? 1 : 0,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    locale: "ar-MA",
    timezoneId: "Africa/Casablanca",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // The compiled server, not `tsc-watch`: a watcher never signals that it is
      // done, and the bytes under test should be the built ones.
      command: "node apps/api/dist/main.js",
      cwd: repoRoot,
      url: `http://127.0.0.1:${apiPort}/api/v1/health/ready`,
      env: serverEnv,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      command: `pnpm --filter @dossier-calm/web dev --port ${webPort} --strictPort --host 127.0.0.1`,
      cwd: repoRoot,
      url: baseURL,
      env: serverEnv,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});
