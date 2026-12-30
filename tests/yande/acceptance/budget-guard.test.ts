import { describe, expect, it } from "vitest";
import { BudgetExceededError, createBudgetGuard } from "@/lib/yande/acceptance/budget-guard";

describe("BudgetGuard", () => {
  it("charges real amounts and tracks remaining/spent accurately", () => {
    const guard = createBudgetGuard(10);
    guard.charge(3);
    guard.charge(4);
    expect(guard.totalSpentUsd).toBeCloseTo(7, 6);
    expect(guard.remainingUsd).toBeCloseTo(3, 6);
  });

  it("refuses a charge that would cross the ceiling — before the caller's real call, not after", () => {
    const guard = createBudgetGuard(10);
    guard.charge(8);
    expect(() => guard.charge(3)).toThrow(BudgetExceededError);
    // The refused charge never partially applied.
    expect(guard.totalSpentUsd).toBeCloseTo(8, 6);
  });

  it("canAfford checks without committing", () => {
    const guard = createBudgetGuard(10);
    guard.charge(9);
    expect(guard.canAfford(1)).toBe(true);
    expect(guard.canAfford(1.01)).toBe(false);
    expect(guard.totalSpentUsd).toBeCloseTo(9, 6); // canAfford never charges
  });

  it("allows a charge that exactly hits the ceiling", () => {
    const guard = createBudgetGuard(5);
    expect(() => guard.charge(5)).not.toThrow();
    expect(guard.remainingUsd).toBe(0);
  });

  it("rejects a negative limit or a negative charge", () => {
    expect(() => createBudgetGuard(-1)).toThrow();
    const guard = createBudgetGuard(10);
    expect(() => guard.charge(-1)).toThrow();
  });

  it("the thrown error names the real attempted, spent and limit amounts", () => {
    const guard = createBudgetGuard(10);
    guard.charge(9);
    try {
      guard.charge(2);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(BudgetExceededError);
      const e = error as BudgetExceededError;
      expect(e.attemptedUsd).toBe(2);
      expect(e.spentUsd).toBe(9);
      expect(e.limitUsd).toBe(10);
    }
  });
});
