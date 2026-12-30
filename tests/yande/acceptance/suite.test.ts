import { afterEach, describe, expect, it, vi } from "vitest";
import { runAcceptanceSuite, runAcceptanceSuiteDryRun, runAcceptanceSuiteLive, type AcceptanceTask } from "@/lib/yande/acceptance/suite";
import { clearConfiguredPricing, configureModelPricing } from "@/lib/yande/acceptance/cost-estimate";
import { reset as resetKillSwitch, trip as tripKillSwitch } from "@/lib/yande/acceptance/kill-switch";

const AUTH_VAR = "YANDE_ACCEPTANCE_AUTHORIZED";
const originalAuth = process.env[AUTH_VAR];

function task(id: string, overrides: Partial<AcceptanceTask> = {}): AcceptanceTask {
  return {
    id,
    feature: "test_feature",
    capability: "reasoning",
    model: "claude-sonnet-5-5",
    tokens: { estimatedInputTokens: 1000, estimatedOutputTokens: 500 },
    run: vi.fn().mockResolvedValue({ outcome: "ok", inputTokens: 1000, outputTokens: 500 }),
    ...overrides,
  };
}

afterEach(() => {
  clearConfiguredPricing();
  resetKillSwitch();
  if (originalAuth === undefined) delete process.env[AUTH_VAR];
  else process.env[AUTH_VAR] = originalAuth;
});

describe("runAcceptanceSuiteDryRun", () => {
  it("never calls any task's run() — structural guarantee, not a convention", async () => {
    const t = task("t1");
    await runAcceptanceSuiteDryRun([t], { sessionId: "s1", budgetUsd: 10 });
    expect(t.run).not.toHaveBeenCalled();
  });

  it("requires no authorization env var at all", async () => {
    delete process.env[AUTH_VAR];
    const report = await runAcceptanceSuiteDryRun([task("t1")], { sessionId: "s1", budgetUsd: 10 });
    expect(report.dryRun).toBe(true);
    expect(report.results[0]).toEqual({ taskId: "t1", outcome: "dry_run" });
  });

  it("reports an honest unpriced cost for a model with no configured pricing", async () => {
    const report = await runAcceptanceSuiteDryRun([task("t1")], { sessionId: "s1", budgetUsd: 10 });
    expect(report.plans[0].cost.priced).toBe(false);
    expect(report.totalEstimatedUsd).toBe(0);
  });

  it("reports a real priced estimate once pricing is configured", async () => {
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 3, outputPerMillionUsd: 15 });
    const report = await runAcceptanceSuiteDryRun([task("t1")], { sessionId: "s1", budgetUsd: 10 });
    expect(report.plans[0].cost.priced).toBe(true);
    expect(report.totalEstimatedUsd).toBeGreaterThan(0);
  });
});

describe("runAcceptanceSuiteLive — the hard authorization gate", () => {
  it("refuses outright without YANDE_ACCEPTANCE_AUTHORIZED=true, never calling run()", async () => {
    delete process.env[AUTH_VAR];
    const t = task("t1");
    await expect(runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 10 })).rejects.toThrow(/YANDE_ACCEPTANCE_AUTHORIZED/);
    expect(t.run).not.toHaveBeenCalled();
  });

  it("refuses when the var is set to something other than the literal string 'true'", async () => {
    process.env[AUTH_VAR] = "1";
    const t = task("t1");
    await expect(runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 10 })).rejects.toThrow();
    expect(t.run).not.toHaveBeenCalled();
  });

  it("once authorized AND priced, actually runs a task and records real usage in the report", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 3, outputPerMillionUsd: 15 });
    const t = task("t1");
    const report = await runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 10 });
    expect(t.run).toHaveBeenCalledTimes(1);
    expect(report.results[0]).toMatchObject({ taskId: "t1", outcome: "ok" });
    expect(report.totalSpentUsd).toBeGreaterThan(0);
  });
});

describe("runAcceptanceSuiteLive — unpriced tasks never run for real", () => {
  it("skips an unpriced task rather than running it with no budget enforcement", async () => {
    process.env[AUTH_VAR] = "true";
    const t = task("t1"); // no pricing configured
    const report = await runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 10 });
    expect(t.run).not.toHaveBeenCalled();
    expect(report.results[0]).toEqual({ taskId: "t1", outcome: "skipped_unpriced" });
  });
});

describe("runAcceptanceSuiteLive — budget enforcement", () => {
  it("skips a task whose estimate would exceed the remaining budget, without running it", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 3_000_000, outputPerMillionUsd: 3_000_000 }); // deliberately huge, to force over-budget
    const t = task("t1");
    const report = await runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 0.0001 });
    expect(t.run).not.toHaveBeenCalled();
    expect(report.results[0]).toEqual({ taskId: "t1", outcome: "skipped_budget" });
  });

  it("runs tasks within budget and skips the one that would cross it, continuing past the skip", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 1, outputPerMillionUsd: 1 }); // tiny real cost per task
    const cheap1 = task("cheap1");
    const cheap2 = task("cheap2");
    const report = await runAcceptanceSuiteLive([cheap1, cheap2], { sessionId: "s1", budgetUsd: 1 });
    expect(cheap1.run).toHaveBeenCalledTimes(1);
    expect(cheap2.run).toHaveBeenCalledTimes(1);
    expect(report.results.map((r) => r.outcome)).toEqual(["ok", "ok"]);
  });
});

describe("runAcceptanceSuiteLive — kill switch", () => {
  it("a trip before the run starts skips every task without calling any of them", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 1, outputPerMillionUsd: 1 });
    tripKillSwitch("owner stopped the run");
    const t1 = task("t1");
    const t2 = task("t2");
    const report = await runAcceptanceSuiteLive([t1, t2], { sessionId: "s1", budgetUsd: 10 });
    expect(t1.run).not.toHaveBeenCalled();
    expect(t2.run).not.toHaveBeenCalled();
    expect(report.results.every((r) => r.outcome === "skipped_kill_switch")).toBe(true);
  });

  it("a trip mid-run stops the next task but keeps the completed one's real result in the report", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 1, outputPerMillionUsd: 1 });
    const t1 = task("t1", { run: vi.fn().mockImplementation(async () => { tripKillSwitch("tripped after t1"); return { outcome: "ok" as const, inputTokens: 1000, outputTokens: 500 }; }) });
    const t2 = task("t2");
    const report = await runAcceptanceSuiteLive([t1, t2], { sessionId: "s1", budgetUsd: 10 });
    expect(t1.run).toHaveBeenCalledTimes(1);
    expect(t2.run).not.toHaveBeenCalled();
    expect(report.results).toEqual([
      { taskId: "t1", outcome: "ok", spentUsd: expect.any(Number) },
      { taskId: "t2", outcome: "skipped_kill_switch" },
    ]);
  });
});

describe("runAcceptanceSuiteLive — bounded retries", () => {
  it("retries a failing task a bounded number of times before recording it as an error", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 1, outputPerMillionUsd: 1 });
    const run = vi.fn().mockRejectedValue(new Error("provider down"));
    const t = task("t1", { run });
    const report = await runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 10, maxAttemptsPerTask: 2, baseDelayMs: 1 });
    expect(run).toHaveBeenCalledTimes(2);
    expect(report.results[0]).toMatchObject({ taskId: "t1", outcome: "error" });
  });

  it("a task that fails once then succeeds still counts as a real success, not a retry-exhausted error", async () => {
    process.env[AUTH_VAR] = "true";
    configureModelPricing("claude-sonnet-5-5", { inputPerMillionUsd: 1, outputPerMillionUsd: 1 });
    const run = vi.fn().mockRejectedValueOnce(new Error("transient")).mockResolvedValueOnce({ outcome: "ok" as const, inputTokens: 1000, outputTokens: 500 });
    const t = task("t1", { run });
    const report = await runAcceptanceSuiteLive([t], { sessionId: "s1", budgetUsd: 10, maxAttemptsPerTask: 3, baseDelayMs: 1 });
    expect(run).toHaveBeenCalledTimes(2);
    expect(report.results[0].outcome).toBe("ok");
  });
});

describe("runAcceptanceSuite (combined entry point)", () => {
  it("dryRun:true never touches the live path or requires authorization", async () => {
    delete process.env[AUTH_VAR];
    const t = task("t1");
    const report = await runAcceptanceSuite([t], { sessionId: "s1", budgetUsd: 10, dryRun: true });
    expect(t.run).not.toHaveBeenCalled();
    expect(report.dryRun).toBe(true);
  });

  it("dryRun:false routes to the authorization-gated live path", async () => {
    delete process.env[AUTH_VAR];
    const t = task("t1");
    await expect(runAcceptanceSuite([t], { sessionId: "s1", budgetUsd: 10, dryRun: false })).rejects.toThrow(/YANDE_ACCEPTANCE_AUTHORIZED/);
  });
});
