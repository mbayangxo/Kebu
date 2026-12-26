#!/usr/bin/env node
// Deterministic fake worker simulating an OOM kill: it exits nonzero with NO JSON on stdout at
// all, which is the real, observed signature of a SIGKILL from the kernel's OOM killer (confirmed
// against a genuine BiRefNet OOM in this sandbox: exit 137, "Killed", empty stdout). We cannot
// portably send ourselves SIGKILL from within the script, but exiting nonzero with empty stdout
// is exactly the information the parent process has to work with in the real case, and is what
// segmentation-worker-process.ts actually inspects to decide "killed" vs "error".
process.exit(137);
