#!/usr/bin/env node
// Simulates a real OOM-kill signature: nonzero exit, empty stdout.
process.exit(137);
