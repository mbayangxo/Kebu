#!/usr/bin/env node
// Deterministic fake worker simulating a hang (e.g. a stuck model download or a pathological
// input) — it never produces output and never exits on its own, so the parent's timeout must be
// the thing that ends it.
setInterval(() => {}, 1000);
