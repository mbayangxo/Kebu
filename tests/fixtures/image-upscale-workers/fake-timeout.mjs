#!/usr/bin/env node
// Simulates a hang: never produces output, never exits on its own.
setInterval(() => {}, 1000);
