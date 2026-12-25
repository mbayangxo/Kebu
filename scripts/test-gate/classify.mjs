// Pure classification logic for the Test Integrity Gate (docs/KEBU_TEST_INTEGRITY_GATE.md,
// ledger row D23). No env reads and no I/O here — every real check (file existence, network
// reachability, env var presence) is done by the caller (scripts/test-gate/run.mjs) and passed
// in as a plain snapshot, so this module is fully testable with synthetic inputs.

/**
 * @typedef {"pglite"|"local_pg"|"hosted_qa"|"paid_ai"|"bare_skip"} GateMechanism
 * @typedef {{ mechanism: GateMechanism, envVar?: string, reasonHint?: string }} Gate
 */

/** Scans one test file's real source text for the known gating conventions already used in
 * this codebase. Returns every gate it matches — a file can match more than one. */
export function classifyGateFile(sourceText) {
  /** @type {Gate[]} */
  const gates = [];

  if (/KEBU_LOCAL_PGLITE_ROOT/.test(sourceText)) {
    gates.push({ mechanism: "pglite", envVar: "KEBU_LOCAL_PGLITE_ROOT" });
  }
  if (/LOCAL_PG_TEST_URL|isLocalPgReachable/.test(sourceText)) {
    gates.push({ mechanism: "local_pg", envVar: "LOCAL_PG_TEST_URL" });
  }
  if (/isQaEnvironment|SUPABASE_QA_DESIGNATED/.test(sourceText)) {
    gates.push({ mechanism: "hosted_qa", envVar: "SUPABASE_QA_URL" });
  }
  if (/ANTHROPIC_API_KEY/.test(sourceText)) {
    gates.push({ mechanism: "paid_ai", envVar: "ANTHROPIC_API_KEY" });
  }

  // Bare `.skip(` / `describe.skip(` / `it.skip(` calls that aren't one of the conditional
  // mechanisms above (those already use `.skipIf(...)`, not a bare `.skip(`). Captures the
  // nearest preceding line comment, if any, as the stated reason — a skip with none is itself
  // a real finding per the gate spec, not swallowed silently.
  const lines = sourceText.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (/\.(?:skip)\(\s*(?:["'`]|\()/.test(lines[i]) && !/skipIf/.test(lines[i])) {
      let reasonHint;
      for (let j = i - 1; j >= Math.max(0, i - 3); j--) {
        const m = lines[j].match(/\/\/\s*(.+)$/);
        if (m) {
          reasonHint = m[1].trim();
          break;
        }
        if (lines[j].trim() && !lines[j].trim().startsWith("//")) break;
      }
      gates.push({ mechanism: "bare_skip", reasonHint });
    }
  }

  return gates;
}

/**
 * @typedef {{
 *   pgliteAvailable: boolean,
 *   pgliteEnvSet: boolean,
 *   localPgReachable: boolean,
 *   localPgEnvSet: boolean,
 *   hostedQaConfigured: boolean,
 *   hostedQaReachable: boolean,
 *   anthropicKeySet: boolean,
 * }} GateEnvSnapshot
 */

/** @typedef {"ready"|"blocked_not_run"|"externally_blocked"|"intentionally_skipped"} GateStatus */

/**
 * The real classification decision for one gate, given a real environment snapshot.
 * "blocked_not_run": the gate's own env var is unset, but the thing it gates IS available
 *   locally right now (an avoidable gap — the var should just be set).
 * "externally_blocked": the real dependency (a hosted service, a paid API key) is not
 *   reachable/available from this sandbox at all — no local configuration fixes this.
 * "intentionally_skipped": a bare `.skip()` — a deliberate code-level decision, not a
 *   technical gap; its `reasonHint` (if any) is the classification's explanation.
 * "ready": the gate's prerequisite is actually satisfied right now — the test should run for
 *   real, not be silently excluded.
 */
export function describeGateStatus(gate, env) {
  switch (gate.mechanism) {
    case "pglite":
      if (env.pgliteEnvSet) return { status: "ready" };
      return {
        status: "blocked_not_run",
        reason: env.pgliteAvailable
          ? "KEBU_LOCAL_PGLITE_ROOT is unset, but the @electric-sql/pglite package is present locally — this test could run right now if the variable were set."
          : "KEBU_LOCAL_PGLITE_ROOT is unset and @electric-sql/pglite is not installed — a local setup gap, not an external block.",
      };
    case "local_pg":
      if (env.localPgReachable) return { status: "ready" };
      return {
        status: env.localPgEnvSet ? "externally_blocked" : "blocked_not_run",
        reason: env.localPgEnvSet
          ? "LOCAL_PG_TEST_URL is set but the configured local Postgres is not reachable right now."
          : "No local Postgres reachable on the default local URL (postgres://…@127.0.0.1:5432/postgres) — set LOCAL_PG_TEST_URL or start one to run this for real.",
      };
    case "hosted_qa":
      if (!env.hostedQaConfigured) {
        return { status: "externally_blocked", reason: "SUPABASE_QA_DESIGNATED/SUPABASE_QA_URL (and keys) are not configured — this needs a dedicated, owner-provisioned QA Supabase project." };
      }
      if (!env.hostedQaReachable) {
        return { status: "externally_blocked", reason: "The configured QA Supabase project's host is unreachable from this sandbox's network right now (DNS/connect failure) — infrastructure-only, not a code defect." };
      }
      return { status: "ready" };
    case "paid_ai":
      if (env.anthropicKeySet) return { status: "ready" };
      return { status: "externally_blocked", reason: "ANTHROPIC_API_KEY is not set — this test exercises a real, paid AI provider call that is never authorized to run without an explicit key." };
    case "bare_skip":
      return { status: "intentionally_skipped", reason: gate.reasonHint ?? "No reason comment found immediately above this .skip() — the skip itself is unexplained and is a real finding, not a clean intentional skip." };
    default:
      return { status: "ready" };
  }
}
