import { defineConfig } from "vitest/config";
import os from "node:os";
import path from "node:path";

const boundedWorkers = process.env.KEBU_TEST_MAX_WORKERS
  ? Number(process.env.KEBU_TEST_MAX_WORKERS)
  : Math.max(1, Math.min(4, os.cpus().length - 2, os.totalmem() <= 16 * 1024 ** 3 ? 2 : 4));

export default defineConfig({
  test: {
    environment: "node",
    // Root-cause fix (ledger row D23): Vitest's own default (5000ms) is fine for a plain
    // unit test, but every real-SQL `.local.test.ts`/`.db.test.ts` file in this repo spins up
    // its own PGlite (WASM Postgres) instance per test, which is CPU-bound to start and run.
    // Run in isolation that easily finishes in under a second; run alongside the other ~117
    // such files in this repo under real worker-level parallelism (several PGlite instances
    // genuinely competing for the same CPUs), several of them blow straight through 5000ms
    // and get killed as "timed out" even though nothing is actually hung — confirmed by
    // re-running the exact same failing tests alone, where every one of them passes cleanly.
    // Several of these files already raised their own `it(..., { timeout: 20000 }, ...)` for
    // exactly this reason (e.g. tests/studio/creative-asset-buyer-checkout.local.test.ts) —
    // this makes that already-proven value the real default for every test, instead of
    // leaving most of the other ~115 files with the same latent, unfixed timeout landmine.
    // A genuinely hung test still fails — just after 20s instead of 5s, which costs nothing
    // in a suite that already runs for minutes.
    testTimeout: 20000,
    hookTimeout: 20000,
    maxWorkers: boundedWorkers,
    fileParallelism: boundedWorkers > 1,
    // Extends `expect` with DOM matchers (toHaveAttribute, toBeInTheDocument, ...)
    // for the .test.tsx files below; a no-op import for every plain .test.ts file
    // that never touches a DOM node.
    setupFiles: ["tests/shims/jest-dom-setup.ts"],
    include: [
      "tests/**/*.test.ts",
      // Real rendered-DOM component tests (e.g. COS21 behavioral accessibility
      // coverage) -- separate from .test.ts; each such file opts into
      // `// @vitest-environment jsdom` itself rather than changing the default
      // "node" environment every other test runs under.
      "tests/**/*.test.tsx",
      "tests/**/*.integration.test.ts",
      "tests/**/*.db.test.ts",
      "tests/**/*.rls.test.ts",
    ],
    exclude: ["tests/**/*.spec.ts", "node_modules/**"],
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
      // next/font transforms run in Next compilation; unit renders use the loader shape.
      "next/font/google": path.resolve(__dirname, "tests/shims/next-font-google.ts"),
      // "server-only" is resolved by Next's own bundler, not a real installed package; see the
      // shim's own doc comment for why a no-op is the correct behavior under plain Vitest.
      "server-only": path.resolve(__dirname, "tests/shims/server-only.ts"),
    },
  },
});
