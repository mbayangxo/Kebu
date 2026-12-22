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
// OWNER FREEZE (2026-12-22): explicit instruction to disable ALL automatic
// git-triggered deployments, including main and the production-serving
// branch, until the owner directly re-authorizes deployment. The project's
// own `deploymentPolicy` API (the clean, project-level way to express this)
// requires a Vercel Pro/Enterprise plan this account does not have
// (`pro_plan_required`) — not upgrading the plan without explicit approval,
// so this script is the practical equivalent: skip every branch,
// unconditionally. A manual deploy (Vercel CLI / dashboard / MCP
// create_deployment) still works on demand — only automatic git-push builds
// are frozen. To lift the freeze: restore the ALWAYS_BUILD allowlist below
// (or remove this unconditional skip) once the owner authorizes it again.
console.log(
  `vercel-ignore-build: all automatic git-triggered builds are frozen per owner instruction (2026-12-22) — deploy manually if one is genuinely needed`,
);
process.exit(0);
