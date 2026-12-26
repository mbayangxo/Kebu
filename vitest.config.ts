import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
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
