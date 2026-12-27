/**
 * Vitest stand-in for the "server-only" marker package. In a real Next.js build this package
 * throws if its module is ever reached from client-bundled code — enforced by Next's own
 * webpack/turbopack resolution, not by anything the package itself exports. It is not installed
 * as a real npm dependency (Next ships its own internal resolution for it), so a plain Vitest
 * run — which bypasses Next's bundler entirely — cannot resolve `import "server-only"` at all
 * without this alias. A no-op import here is the correct behavior for a unit test: tests always
 * run in a real Node (server) context, so the guard this package exists to enforce is already
 * satisfied, not bypassed.
 */
export {};
