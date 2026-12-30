#!/usr/bin/env node
// Test Integrity Gate (docs/KEBU_TEST_INTEGRITY_GATE.md, ledger row D23) — the real runner.
// Never prints secret values (only presence booleans), same convention as
// scripts/check-commerce-qa-env.mjs. Usage: node scripts/test-gate/run.mjs [vitest path filter...]
import { readFileSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { resolve, join, relative } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { classifyGateFile, describeGateStatus } from "./classify.mjs";

const ROOT = resolve(import.meta.dirname, "../..");

function findTestFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) out.push(...findTestFiles(full));
    else if (/\.(test\.tsx?|db\.test\.ts|rls\.test\.ts|integration\.test\.ts)$/.test(entry)) out.push(full);
  }
  return out;
}

async function checkLocalPgReachable() {
  try {
    // @ts-expect-error — pg is a runtime dependency, not typed here
    const { Pool } = await import("pg");
    const url = process.env.LOCAL_PG_TEST_URL ?? "postgres://postgres:localtest@127.0.0.1:5432/postgres";
    const pool = new Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 1500 });
    try {
      await pool.query("select 1");
      return true;
    } finally {
      await pool.end().catch(() => {});
    }
  } catch {
    return false;
  }
}

async function checkHostedQaReachable(url) {
  if (!url) return false;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    await fetch(url, { method: "HEAD", signal: controller.signal }).catch(() =>
      fetch(url, { method: "GET", signal: controller.signal }),
    );
    clearTimeout(timeout);
    return true;
  } catch {
    return false;
  }
}

function buildEnvSnapshot(localPgReachable, hostedQaReachable) {
  return {
    pgliteAvailable: existsSync(join(ROOT, "node_modules/@electric-sql/pglite/dist/index.js")),
    pgliteEnvSet: Boolean(process.env.KEBU_LOCAL_PGLITE_ROOT?.trim()),
    localPgReachable,
    localPgEnvSet: Boolean(process.env.LOCAL_PG_TEST_URL?.trim()),
    hostedQaConfigured: Boolean(
      process.env.SUPABASE_QA_DESIGNATED === "true" &&
        process.env.SUPABASE_QA_URL?.trim() &&
        process.env.SUPABASE_QA_ANON_KEY?.trim() &&
        process.env.SUPABASE_QA_SERVICE_ROLE_KEY?.trim(),
    ),
    hostedQaReachable,
    anthropicKeySet: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
  };
}

const isolatedTimingSuites = [
  "tests/create/large-project-perf.test.ts",
  "tests/studio/video-render.test.ts",
];

function runVitestJson(args) {
  const directory = mkdtempSync(join(tmpdir(), "test-gate-"));
  const outFile = join(directory, "report.json");
  try {
    const run = spawnSync(process.execPath, [
      join(ROOT, "node_modules/vitest/vitest.mjs"), "run", ...args,
      "--reporter=json", `--outputFile=${outFile}`,
    ], { cwd: ROOT, stdio: "ignore", env: process.env });
    if (!existsSync(outFile)) throw new Error("Vitest did not produce a JSON report.");
    const report = JSON.parse(readFileSync(outFile, "utf8"));
    return { testResults: report.testResults, success: run.status === 0 && report.success === true };
  } finally {
    // The raw JSON may serialize a test client or a temporary connection string.
    rmSync(directory, { recursive: true, force: true });
  }
}

function runRegression(pathFilters) {
  // A full run may set its worker count. Explicit subsets and other Vitest options
  // retain the caller's scope. Run timing assertions before loading the parallel pool.
  if (!pathFilters.every(arg => /^--maxWorkers=[1-9]\d*$/.test(arg))) return runVitestJson(pathFilters);

  console.log("Running serialization and real video timing suites in a dedicated process.");
  const timing = runVitestJson([...isolatedTimingSuites, "--maxWorkers=1"]);
  const timingFiles = new Set(timing.testResults.map(result => relative(ROOT, result.name)));
  if (isolatedTimingSuites.some(file => !timingFiles.has(file))) {
    throw new Error("A required timing suite was not discovered.");
  }
  for (const suite of timing.testResults) {
    if (!suite.assertionResults.length || suite.assertionResults.some(assertion => !["passed", "failed"].includes(assertion.status))) {
      throw new Error(`A required timing check did not run in ${relative(ROOT, suite.name)}. Check that the bundled FFmpeg and FFprobe run.`);
    }
  }

  console.log("Running remaining regression suites.");
  const remaining = runVitestJson([...pathFilters, ...isolatedTimingSuites.flatMap(file => ["--exclude", file])]);
  if (remaining.testResults.some(result => timingFiles.has(relative(ROOT, result.name)))) {
    throw new Error("A timing suite was also discovered in the parallel run.");
  }
  return {
    testResults: [...timing.testResults, ...remaining.testResults],
    success: timing.success && remaining.success,
  };
}

async function main() {
  const pathFilters = process.argv.slice(2);
  console.log("Test Integrity Gate — real test discovery + classification (never a file-count guess)\n");

  const testFiles = findTestFiles(join(ROOT, "tests"));
  console.log(`Scanned ${testFiles.length} real test files under tests/.`);

  const localPgReachable = await checkLocalPgReachable();
  const hostedQaConfigured = Boolean(
    process.env.SUPABASE_QA_DESIGNATED === "true" &&
      process.env.SUPABASE_QA_URL?.trim() &&
      process.env.SUPABASE_QA_ANON_KEY?.trim() &&
      process.env.SUPABASE_QA_SERVICE_ROLE_KEY?.trim(),
  );
  const hostedQaReachable = hostedQaConfigured ? await checkHostedQaReachable(process.env.SUPABASE_QA_URL) : false;
  const env = buildEnvSnapshot(localPgReachable, hostedQaReachable);

  console.log("Real environment check (never prints secret values, only presence/reachability):");
  console.log(`  PGlite package present locally: ${env.pgliteAvailable}; KEBU_LOCAL_PGLITE_ROOT set: ${env.pgliteEnvSet}`);
  console.log(`  Local Postgres reachable right now: ${env.localPgReachable}; LOCAL_PG_TEST_URL set: ${env.localPgEnvSet}`);
  console.log(`  Hosted QA Supabase configured: ${env.hostedQaConfigured}; reachable right now: ${env.hostedQaReachable}`);
  console.log(`  ANTHROPIC_API_KEY set: ${env.anthropicKeySet}\n`);

  /** @type {Map<string, {gates: ReturnType<typeof classifyGateFile>, decisions: ReturnType<typeof describeGateStatus>[]}>} */
  const fileClassification = new Map();
  for (const file of testFiles) {
    const src = readFileSync(file, "utf8");
    const gates = classifyGateFile(src);
    if (gates.length) {
      const decisions = gates.map((g) => ({ ...describeGateStatus(g, env), gate: g }));
      fileClassification.set(relative(ROOT, file), { gates, decisions });
    }
  }

  console.log(`Classified ${fileClassification.size} files with at least one known gating mechanism.\n`);

  const report = runRegression(pathFilters);

  let discovered = 0, executed = 0, passed = 0, failed = 0, skipped = 0, externallyBlocked = 0;
  const blockedNotRunFiles = [];
  const externallyBlockedFiles = [];
  const unexplainedSkips = [];
  const genuineFailures = [];

  for (const fileResult of report.testResults) {
    const relPath = relative(ROOT, fileResult.name);
    const classification = fileClassification.get(relPath);
    const fileTestCount = fileResult.assertionResults.length || 1; // a hook-throw failure has 0 real assertionResults

    discovered += fileTestCount;

    const realRuns = fileResult.assertionResults.filter((a) => a.status === "passed" || a.status === "failed");
    executed += realRuns.length;
    passed += realRuns.filter((a) => a.status === "passed").length;

    const realFails = realRuns.filter((a) => a.status === "failed").length;
    const cleanSkips = fileResult.assertionResults.filter((a) => a.status === "skipped" || a.status === "pending").length;
    const hookThrewWithNoAssertions = fileResult.status === "failed" && fileResult.assertionResults.length === 0;

    if (!classification) {
      failed += realFails + (hookThrewWithNoAssertions ? fileTestCount : 0);
      if (hookThrewWithNoAssertions) genuineFailures.push({ file: relPath, test: "(suite failed before an assertion ran)" });
      skipped += cleanSkips;
      for (const a of realRuns.filter((x) => x.status === "failed")) genuineFailures.push({ file: relPath, test: a.fullName ?? a.title });
      continue;
    }

    const hostedOrPaid = classification.decisions.find((d) => d.gate.mechanism === "hosted_qa" || d.gate.mechanism === "paid_ai");
    const localGate = classification.decisions.find((d) => d.gate.mechanism === "pglite" || d.gate.mechanism === "local_pg");
    const bareSkip = classification.decisions.filter((d) => d.gate.mechanism === "bare_skip");

    if (hookThrewWithNoAssertions && hostedOrPaid && hostedOrPaid.status === "externally_blocked") {
      // The exact builder-qa-authz.test.ts case: vars nominally set, real network call failed
      // inside beforeAll before any it() body ran. Infrastructure-unreachable, not a code defect.
      externallyBlocked += fileTestCount;
      externallyBlockedFiles.push({ file: relPath, reason: hostedOrPaid.reason });
      continue;
    }
    if (hookThrewWithNoAssertions) {
      failed += fileTestCount; // a real, unclassified hook failure — a genuine defect, report as failed
      genuineFailures.push({ file: relPath, test: "(beforeAll/beforeEach hook threw before any test body ran)" });
      continue;
    }

    failed += realFails;
    for (const a of realRuns.filter((x) => x.status === "failed")) genuineFailures.push({ file: relPath, test: a.fullName ?? a.title });
    if (cleanSkips > 0) {
      if (hostedOrPaid) {
        externallyBlocked += cleanSkips;
        externallyBlockedFiles.push({ file: relPath, reason: hostedOrPaid.reason });
      } else if (localGate && localGate.status === "blocked_not_run") {
        skipped += 0;
        blockedNotRunFiles.push({ file: relPath, reason: localGate.reason });
        // blocked-not-run is its own bucket — counted separately below, not folded into skipped.
      } else if (bareSkip.length) {
        skipped += cleanSkips;
        for (const b of bareSkip) if (!b.gate.reasonHint) unexplainedSkips.push(relPath);
      } else {
        skipped += cleanSkips;
      }
    }
  }
  // Scoped to exactly the files vitest actually discovered in THIS invocation — not every
  // classified file in the whole repo, so these six numbers describe one real run's scope,
  // not a mix of "this run" and "everything that could theoretically be blocked anywhere."
  const blockedNotRunCount = blockedNotRunFiles.length;

  console.log("=== Real regression report — six categories, not a collapsed three (this run's scope only) ===");
  console.log(`  Discovered:         ${discovered}`);
  console.log(`  Executed:           ${executed}`);
  console.log(`  Passed:             ${passed}`);
  console.log(`  Failed:             ${failed}`);
  console.log(`  Skipped:            ${skipped}`);
  console.log(`  Externally blocked: ${externallyBlocked}`);
  console.log(`  Blocked-not-run (files, local prereq avoidable): ${blockedNotRunCount}\n`);
  console.log(`(Separately, across the whole tests/ tree regardless of this run's scope: ${fileClassification.size} files carry at least one known gate — see the full-suite report for their individual classification.)\n`);

  if (blockedNotRunFiles.length) {
    console.log("Blocked-not-run — a local env var is unset but the dependency IS available locally (fixable right now):");
    for (const b of blockedNotRunFiles.slice(0, 20)) console.log(`  - ${b.file}: ${b.reason}`);
    if (blockedNotRunFiles.length > 20) console.log(`  … and ${blockedNotRunFiles.length - 20} more.`);
    console.log();
  }
  if (externallyBlockedFiles.length) {
    console.log("Externally blocked — a real hosted/paid dependency is unavailable from this sandbox:");
    for (const b of externallyBlockedFiles.slice(0, 20)) console.log(`  - ${b.file}: ${b.reason}`);
    if (externallyBlockedFiles.length > 20) console.log(`  … and ${externallyBlockedFiles.length - 20} more.`);
    console.log();
  }
  if (unexplainedSkips.length) {
    console.log("Unexplained bare .skip() — no reason comment found, itself a finding per the gate spec:");
    for (const f of [...new Set(unexplainedSkips)]) console.log(`  - ${f}`);
    console.log();
  }
  if (genuineFailures.length) {
    console.log("Genuinely failed — ran for real and a real assertion (or hook) failed, not an environment-config gap:");
    for (const f of genuineFailures.slice(0, 30)) console.log(`  - ${f.file} > ${f.test}`);
    if (genuineFailures.length > 30) console.log(`  … and ${genuineFailures.length - 30} more.`);
    console.log();
  }

  // The real gating behavior: a mandatory, locally-available dependency (PGlite is bundled in
  // node_modules — there is never a legitimate reason it isn't configured in this repo) being
  // unset is exactly the D23 failure mode. Fail the gate so this can't silently recur.
  if (!env.pgliteEnvSet && env.pgliteAvailable && blockedNotRunFiles.length > 0) {
    console.log(`GATE FAILED: ${blockedNotRunFiles.length} file(s) are blocked-not-run because KEBU_LOCAL_PGLITE_ROOT is unset, though the package is present locally. Set it (e.g. KEBU_LOCAL_PGLITE_ROOT=$(pwd)/node_modules/@electric-sql/pglite) to run every mandatory local test for real, instead of silently excluding it.`);
    process.exitCode = 1;
  } else if (failed > 0 || report.success === false) {
    console.log("GATE FAILED: Vitest reported a failing test, suite, or worker.");
    process.exitCode = 1;
  } else {
    console.log("GATE PASSED: Vitest succeeded and no mandatory local tests were excluded by missing prerequisites.");
  }
}

main().catch((err) => {
  console.error("Test Integrity Gate failed to run:", err.message);
  process.exitCode = 2;
});
