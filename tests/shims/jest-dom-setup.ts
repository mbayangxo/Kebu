// Extends vitest's `expect` with DOM matchers (toHaveAttribute, toBeDisabled, ...)
// used by the real rendered-DOM component tests (tests/**/*.test.tsx). Importing
// this in a plain .test.ts file that never renders anything is a no-op: the
// matchers are only invoked, never required, by tests that don't need them.
import "@testing-library/jest-dom/vitest";
