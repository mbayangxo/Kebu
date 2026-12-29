import { defineConfig, devices } from "playwright/test";

/**
 * Dedicated config for running this repo's real local-acceptance suites
 * (`tests/**\/*.local.spec.ts`) directly.
 *
 * playwright.config.ts (the default, CI-safe config) deliberately EXCLUDES these files
 * (`testIgnore: "**\/*.local.spec.ts"`) since they require a real local Supabase stack
 * (Postgres + GoTrue + PostgREST + Storage) and a real `next dev` server, never a hosted
 * preview — and, confirmed while building docs/KEBU_LOCAL_DEV_SETUP.md, `testIgnore` cannot
 * be overridden from the CLI, so even `npx playwright test <local-spec-path>` against the
 * default config fails with "No tests found" no matter how exact the path argument is. This
 * file exists so the suites' own header comments (e.g.
 * tests/platform/d33-acceptance-explore.local.spec.ts) describe a command that actually works.
 *
 * Usage (see docs/KEBU_LOCAL_DEV_SETUP.md for the full real-acceptance walkthrough):
 *   KEBU_E2E_BASE_URL=http://localhost:3000 \
 *   npx playwright test --config=playwright.local.config.ts tests/platform/some.local.spec.ts
 */
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.local.spec.ts",
  timeout: 180_000,
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    // Real-world-verified trap (see tests/platform/d33-acceptance-explore.local.spec.ts's own
    // header): Next's dev server treats `localhost` and `127.0.0.1` as different origins for
    // HMR and silently never hydrates against the literal IP. Default to the one that works.
    baseURL: process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
