/**
 * A hard spending ceiling for one live-AI acceptance suite run (queue item #13, §3). Real
 * accounting: every charge is a real, already-known USD amount (from a completed call's
 * actual token usage × configured pricing, or a pre-flight estimate) — this module does not
 * predict anything, it just refuses to let cumulative spend cross the ceiling without a
 * second, explicit authorization.
 */

export class BudgetExceededError extends Error {
  constructor(
    public readonly attemptedUsd: number,
    public readonly spentUsd: number,
    public readonly limitUsd: number,
  ) {
    super(`Budget exceeded: spending $${attemptedUsd.toFixed(4)} would bring total spend to $${(spentUsd + attemptedUsd).toFixed(4)}, over the $${limitUsd.toFixed(2)} limit.`);
    this.name = "BudgetExceededError";
  }
}

export class BudgetGuard {
  private spentUsd = 0;
  constructor(private readonly limitUsd: number) {
    if (limitUsd < 0) throw new Error("A budget limit cannot be negative.");
  }

  get remainingUsd(): number {
    return Math.max(0, this.limitUsd - this.spentUsd);
  }

  get totalSpentUsd(): number {
    return this.spentUsd;
  }

  /** Reserves (and immediately commits) a real charge. Throws BEFORE the caller makes the
   * real call it was reserving for, if that charge would cross the ceiling — the budget check
   * must happen before spending, not after. */
  charge(amountUsd: number): void {
    if (amountUsd < 0) throw new Error("A charge cannot be negative.");
    if (this.spentUsd + amountUsd > this.limitUsd) {
      throw new BudgetExceededError(amountUsd, this.spentUsd, this.limitUsd);
    }
    this.spentUsd += amountUsd;
  }

  /** True if a hypothetical charge of this size would still fit — lets a caller check without
   * committing, e.g. to decide whether to even attempt a task. */
  canAfford(amountUsd: number): boolean {
    return this.spentUsd + amountUsd <= this.limitUsd;
  }
}

export function createBudgetGuard(limitUsd: number): BudgetGuard {
  return new BudgetGuard(limitUsd);
}
