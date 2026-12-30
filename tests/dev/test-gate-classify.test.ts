import { describe, expect, it } from "vitest";
import { classifyGateFile, describeGateStatus } from "../../scripts/test-gate/classify.mjs";

describe("classifyGateFile — real classification of this codebase's own gating conventions", () => {
  it("detects the PGlite gate", () => {
    const src = `const root = process.env.KEBU_LOCAL_PGLITE_ROOT;\ndescribe.skipIf(!root)("x", () => {});`;
    expect(classifyGateFile(src)).toContainEqual({ mechanism: "pglite", envVar: "KEBU_LOCAL_PGLITE_ROOT" });
  });

  it("detects the local-Postgres gate", () => {
    const src = `import { isLocalPgReachable } from "./db/x";\nbeforeAll(async () => { if (!(await isLocalPgReachable())) return; });`;
    expect(classifyGateFile(src)).toContainEqual({ mechanism: "local_pg", envVar: "LOCAL_PG_TEST_URL" });
  });

  it("detects the hosted-QA gate", () => {
    const src = `const SKIP = !isQaEnvironment();\ndescribe.skipIf(SKIP)("x", () => {});`;
    expect(classifyGateFile(src)).toContainEqual({ mechanism: "hosted_qa", envVar: "SUPABASE_QA_URL" });
  });

  it("detects the paid-AI gate", () => {
    const src = `const SKIP = !process.env.ANTHROPIC_API_KEY;\ndescribe.skipIf(SKIP)("x", () => {});`;
    expect(classifyGateFile(src)).toContainEqual({ mechanism: "paid_ai", envVar: "ANTHROPIC_API_KEY" });
  });

  it("detects a bare .skip() and captures its preceding comment as the stated reason", () => {
    const src = `describe("x", () => {\n  // Flaky under load, tracked in issue #42\n  it.skip("y", () => {});\n});`;
    const gates = classifyGateFile(src);
    expect(gates).toContainEqual({ mechanism: "bare_skip", reasonHint: "Flaky under load, tracked in issue #42" });
  });

  it("flags a bare .skip() with no preceding comment as having no reason hint", () => {
    const src = `describe("x", () => {\n  it.skip("y", () => {});\n});`;
    const gates = classifyGateFile(src);
    expect(gates.find((g: { mechanism: string }) => g.mechanism === "bare_skip")?.reasonHint).toBeUndefined();
  });

  it("never mistakes a conditional skipIf for a bare, unexplained skip", () => {
    const src = `describe.skipIf(!root)("x", () => {});`;
    const gates = classifyGateFile(src);
    expect(gates.some((g: { mechanism: string }) => g.mechanism === "bare_skip")).toBe(false);
  });

  it("a file can match more than one gate", () => {
    const src = `const root = process.env.KEBU_LOCAL_PGLITE_ROOT;\nconst key = process.env.ANTHROPIC_API_KEY;`;
    const gates = classifyGateFile(src);
    expect(gates.map((g: { mechanism: string }) => g.mechanism).sort()).toEqual(["paid_ai", "pglite"]);
  });
});

describe("describeGateStatus — the real three-way (plus ready) decision", () => {
  const baseEnv = {
    pgliteAvailable: true,
    pgliteEnvSet: false,
    localPgReachable: false,
    localPgEnvSet: false,
    hostedQaConfigured: false,
    hostedQaReachable: false,
    anthropicKeySet: false,
  };

  it("PGlite: env unset but the package IS available locally -> blocked_not_run (avoidable)", () => {
    const result = describeGateStatus({ mechanism: "pglite" }, baseEnv);
    expect(result.status).toBe("blocked_not_run");
    expect(result.reason).toMatch(/is present locally/);
  });

  it("PGlite: env set -> ready", () => {
    const result = describeGateStatus({ mechanism: "pglite" }, { ...baseEnv, pgliteEnvSet: true });
    expect(result.status).toBe("ready");
  });

  it("local Postgres: no env override, not reachable -> blocked_not_run (the default URL just isn't running)", () => {
    const result = describeGateStatus({ mechanism: "local_pg" }, baseEnv);
    expect(result.status).toBe("blocked_not_run");
  });

  it("local Postgres: an explicit URL is configured but unreachable -> externally_blocked", () => {
    const result = describeGateStatus({ mechanism: "local_pg" }, { ...baseEnv, localPgEnvSet: true, localPgReachable: false });
    expect(result.status).toBe("externally_blocked");
  });

  it("local Postgres: reachable -> ready", () => {
    const result = describeGateStatus({ mechanism: "local_pg" }, { ...baseEnv, localPgReachable: true });
    expect(result.status).toBe("ready");
  });

  it("hosted QA: not configured at all -> externally_blocked, not a plain skip", () => {
    const result = describeGateStatus({ mechanism: "hosted_qa" }, baseEnv);
    expect(result.status).toBe("externally_blocked");
    expect(result.reason).toMatch(/not configured/);
  });

  it("hosted QA: configured but the real host is unreachable right now -> externally_blocked (the real session-wide case this whole session hit)", () => {
    const result = describeGateStatus({ mechanism: "hosted_qa" }, { ...baseEnv, hostedQaConfigured: true, hostedQaReachable: false });
    expect(result.status).toBe("externally_blocked");
    expect(result.reason).toMatch(/unreachable from this sandbox/);
  });

  it("hosted QA: configured and reachable -> ready", () => {
    const result = describeGateStatus({ mechanism: "hosted_qa" }, { ...baseEnv, hostedQaConfigured: true, hostedQaReachable: true });
    expect(result.status).toBe("ready");
  });

  it("paid AI: no key -> externally_blocked, never conflated with a plain local skip", () => {
    const result = describeGateStatus({ mechanism: "paid_ai" }, baseEnv);
    expect(result.status).toBe("externally_blocked");
  });

  it("paid AI: key present -> ready", () => {
    const result = describeGateStatus({ mechanism: "paid_ai" }, { ...baseEnv, anthropicKeySet: true });
    expect(result.status).toBe("ready");
  });

  it("bare skip with a reason -> intentionally_skipped, carrying the real reason through", () => {
    const result = describeGateStatus({ mechanism: "bare_skip", reasonHint: "Covered by the newer E2E suite instead" }, baseEnv);
    expect(result.status).toBe("intentionally_skipped");
    expect(result.reason).toBe("Covered by the newer E2E suite instead");
  });

  it("bare skip with NO reason -> intentionally_skipped but explicitly flagged as unexplained, per the gate spec's own rule", () => {
    const result = describeGateStatus({ mechanism: "bare_skip" }, baseEnv);
    expect(result.status).toBe("intentionally_skipped");
    expect(result.reason).toMatch(/unexplained/);
  });
});
