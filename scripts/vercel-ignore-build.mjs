#!/usr/bin/env node
// Vercel "Ignored Build Step": exit 1 to let a build PROCEED, exit 0 to SKIP it.
//
// Root cause (found 2026-12-22): vercel.json previously listed individual
// branches under git.deploymentEnabled.<branch> = false to stop them
// auto-deploying on every push. That allowlist was last updated ~Nov 12 and
// never kept current — this repo has since created 150+ branches, including
// the two most actively pushed (work/studio-immersive-native,
// work/kebu-creative-integration-candidate), none of which were ever added.
// Every push to every one of those auto-deployed, unrestricted, which is the
// likely driver of repeatedly exhausting Vercel's request/build quota.
//
// Single source of truth: scripts/deployment-freeze.json. The Deployment
// Control admin console (app/admin/infrastructure/deployment) reads the SAME
// file via lib/platform/deployment-freeze.ts, so this script and the admin
// view can never disagree about what's frozen or why. To lift the freeze,
// edit deployment-freeze.json (set "frozen": false) and commit — do not add
// a second freeze mechanism here or anywhere else.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const configPath = join(here, "deployment-freeze.json");

function loadConfig() {
  try {
    return JSON.parse(readFileSync(configPath, "utf8"));
  } catch (err) {
    // Fail safe toward NOT deploying unattended if the config is unreadable —
    // an owner who meant to freeze should never get a surprise deploy because
    // this file was deleted or malformed. Logged so it's visible in build logs.
    console.error(
      `vercel-ignore-build: could not read ${configPath} (${err?.message ?? err}); defaulting to frozen (skip build) for safety`,
    );
    return { frozen: true, reason: "deployment-freeze.json unreadable — defaulting to frozen for safety" };
  }
}

const config = loadConfig();

if (config.frozen) {
  console.log(
    `vercel-ignore-build: automatic git-triggered builds are frozen (since ${config.since ?? "unknown"}) — ${config.reason ?? "owner freeze"}. Manual deploys ${config.manualDeploysAllowed === false ? "are also blocked" : "still work on demand"}.`,
  );
  process.exit(0);
}

console.log("vercel-ignore-build: not frozen — letting this build proceed.");
process.exit(1);
