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
// A static list does not scale with how fast this repo creates branches. This
// replaces it with one general rule: only branches that actually serve real
// traffic get an automatic build. Everything else can still be deployed
// on demand (Vercel CLI / dashboard / MCP create_deployment) when someone
// genuinely needs a preview build to browser-verify something.
const ref = process.env.VERCEL_GIT_COMMIT_REF || "";

const ALWAYS_BUILD = new Set([
  "main",
  "work/prod-merge-dec15", // currently aliased to production: maylecor.com, k-direction.com
]);

if (ALWAYS_BUILD.has(ref)) {
  console.log(`vercel-ignore-build: building "${ref}" (production-serving branch)`);
  process.exit(1);
}

console.log(
  `vercel-ignore-build: skipping "${ref}" (not production-serving) — deploy manually if a preview build is actually needed`,
);
process.exit(0);
