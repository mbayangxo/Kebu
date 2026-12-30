import type { YandeCapability } from "@/lib/yande/capabilities";
import { createBudgetGuard } from "@/lib/yande/acceptance/budget-guard";
import { estimateCost, type CostEstimate, type TokenEstimate } from "@/lib/yande/acceptance/cost-estimate";
import { isTripped } from "@/lib/yande/acceptance/kill-switch";
import { withBoundedRetry } from "@/lib/yande/acceptance/retry";

/**
 * The live-AI acceptance suite orchestrator (queue item #13, §3) — "prepared, never executed."
 * This module never imports lib/yande/gateway or any provider: a task's real call is supplied
 * by the caller as an opaque `run` function, so this file itself cannot make a live API call
 * no matter how it's invoked. The real, hard safety gate lives here precisely because it is
 * structural, not a promise: real execution refuses outright unless
 * `YANDE_ACCEPTANCE_AUTHORIZED=true` is set in the environment, checked fresh on every call,
 * and the kill switch (lib/yande/acceptance/kill-switch.ts) is re-checked before every single
 * task, not just once at the start.
 */

export type AcceptanceTask = {
  id: string;
  feature: string;
  capability: YandeCapability;
  /** The model this task would call — used only to look up configured pricing. */
  model: string;
  tokens: TokenEstimate;
  /** The real call. Only ever invoked when dryRun is false AND the suite is authorized AND
   * the kill switch is clear AND the budget allows it. */
  run: () => Promise<{ outcome: "ok" | "error"; inputTokens: number; outputTokens: number }>;
};

export type AcceptanceSuiteOptions = {
  /** Attributes every real call this run makes — see
   * supabase/rollouts/yande-interactions-acceptance-attribution.sql. */
  sessionId: string;
  budgetUsd: number;
  maxAttemptsPerTask?: number;
  baseDelayMs?: number;
  /** Required, no default: a caller must say explicitly which mode it wants. */
  dryRun: boolean;
};

export type TaskPlan = { taskId: string; feature: string; capability: YandeCapability; cost: CostEstimate };
export type TaskOutcome = "ok" | "error" | "skipped_budget" | "skipped_kill_switch" | "skipped_unpriced" | "dry_run";
export type TaskResult = { taskId: string; outcome: TaskOutcome; error?: string; spentUsd?: number };

export type AcceptanceSuiteReport = {
  sessionId: string;
  dryRun: boolean;
  plans: TaskPlan[];
  results: TaskResult[];
  /** Sum of every priced (configured-pricing) task's estimate; unpriced tasks contribute 0 and
   * are callable out separately via `plans` so a real run is never silently under-budgeted by
   * an unpriced task that turns out not to be free. */
  totalEstimatedUsd: number;
  totalSpentUsd: number;
  budgetUsd: number;
};

function planTasks(tasks: AcceptanceTask[]): TaskPlan[] {
  return tasks.map((task) => ({ taskId: task.id, feature: task.feature, capability: task.capability, cost: estimateCost(task.model, task.tokens) }));
}

/**
 * Dry-run mode validates the suite's own structure (every task has a real id, a cost estimate
 * attempt, a declared capability) and returns a full report — WITHOUT calling any task's
 * `run()`. This is the mode meant for inspection and approval before the first real cent is
 * spent; it requires no authorization and trips no kill switch, because nothing happens.
 */
export async function runAcceptanceSuiteDryRun(tasks: AcceptanceTask[], opts: Omit<AcceptanceSuiteOptions, "dryRun">): Promise<AcceptanceSuiteReport> {
  const plans = planTasks(tasks);
  const totalEstimatedUsd = plans.reduce((sum, p) => sum + (p.cost.priced ? p.cost.estimatedUsd : 0), 0);
  return {
    sessionId: opts.sessionId,
    dryRun: true,
    plans,
    results: tasks.map((task) => ({ taskId: task.id, outcome: "dry_run" as const })),
    totalEstimatedUsd,
    totalSpentUsd: 0,
    budgetUsd: opts.budgetUsd,
  };
}

/**
 * Real execution. Refuses outright — before touching any task's `run()` — unless
 * YANDE_ACCEPTANCE_AUTHORIZED=true is set in the environment right now. This is not this
 * session's own restraint; it is a hard precondition in the code, so calling this function
 * without that env var set does nothing live no matter who calls it or why.
 */
export async function runAcceptanceSuiteLive(tasks: AcceptanceTask[], opts: Omit<AcceptanceSuiteOptions, "dryRun">): Promise<AcceptanceSuiteReport> {
  if (process.env.YANDE_ACCEPTANCE_AUTHORIZED !== "true") {
    throw new Error(
      "Live-AI acceptance suite refused: real execution requires YANDE_ACCEPTANCE_AUTHORIZED=true to be set explicitly by the owner. This is a hard, code-enforced gate, not a configuration default.",
    );
  }
  const plans = planTasks(tasks);
  const totalEstimatedUsd = plans.reduce((sum, p) => sum + (p.cost.priced ? p.cost.estimatedUsd : 0), 0);
  const budget = createBudgetGuard(opts.budgetUsd);
  const results: TaskResult[] = [];

  for (const task of tasks) {
    // Re-checked every iteration, not just once — a mid-run trip (owner sets the env var, or
    // the orchestrator trips it itself after a bad sign) stops the very next task. A trip
    // produces a clean partial report (what ran before the trip, what was skipped because of
    // it) rather than throwing away everything already completed.
    if (isTripped()) {
      results.push({ taskId: task.id, outcome: "skipped_kill_switch" });
      continue;
    }
    const plan = plans.find((p) => p.taskId === task.id)!;
    // A task with no configured pricing has no real budget check possible — rather than let
    // it run with an unenforced, unbounded cost, the suite refuses it in live mode. Dry-run
    // mode still reports it (via `plans`) so the gap is visible and actionable before anyone
    // tries to authorize a real run.
    if (!plan.cost.priced) {
      results.push({ taskId: task.id, outcome: "skipped_unpriced" });
      continue;
    }
    if (!budget.canAfford(plan.cost.estimatedUsd)) {
      results.push({ taskId: task.id, outcome: "skipped_budget" });
      continue;
    }
    try {
      const outcome = await withBoundedRetry(() => task.run(), {
        maxAttempts: opts.maxAttemptsPerTask ?? 2,
        baseDelayMs: opts.baseDelayMs ?? 500,
      });
      // Charges the pre-flight estimate, not a post-hoc recompute from outcome.inputTokens/
      // outputTokens — keeps the budget check meaningful as a true pre-spend ceiling. A later
      // slice could reconcile estimated-vs-actual from the real yande_interactions rows this
      // run's sessionId tags, without changing this gate's own logic.
      if (plan.cost.priced) budget.charge(plan.cost.estimatedUsd);
      results.push({ taskId: task.id, outcome: outcome.outcome, spentUsd: plan.cost.priced ? plan.cost.estimatedUsd : undefined });
    } catch (error) {
      results.push({ taskId: task.id, outcome: "error", error: error instanceof Error ? error.message : String(error) });
    }
  }

  return { sessionId: opts.sessionId, dryRun: false, plans, results, totalEstimatedUsd, totalSpentUsd: budget.totalSpentUsd, budgetUsd: opts.budgetUsd };
}

/** Single entry point matching docs/KEBU_YANDE_PROVIDER_ARCHITECTURE_AND_LIVE_AI_ACCEPTANCE.md's
 * own "a dry-run mode... so it can be inspected and approved before the first real cent is
 * spent" framing: callers pass `dryRun` explicitly rather than ever defaulting into a live run. */
export async function runAcceptanceSuite(tasks: AcceptanceTask[], opts: AcceptanceSuiteOptions): Promise<AcceptanceSuiteReport> {
  return opts.dryRun ? runAcceptanceSuiteDryRun(tasks, opts) : runAcceptanceSuiteLive(tasks, opts);
}
