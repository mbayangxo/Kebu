#!/usr/bin/env node
// Deterministic fake worker simulating a caught, reported error (e.g. a corrupt input or an
// unsupported image shape) — the worker ran, failed cleanly, and told us why.
console.log(JSON.stringify({ ok: false, error: "simulated decode failure: unsupported pixel format" }));
process.exit(1);
