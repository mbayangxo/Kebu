import { describe, expect, it } from "vitest";
import { GENERATION_LEASE_TIMEOUT_MS, shouldSendAdvance } from "@/lib/generation/poll";

describe("shouldSendAdvance", () => {
  const now = Date.parse("2026-01-01T00:00:00.000Z");

  it("always advances a queued run — nothing is in flight to wait on", () => {
    expect(shouldSendAdvance("queued", new Date(now).toISOString(), now)).toBe(true);
    // Even if updated_at is stale/garbage, "queued" always needs a kick.
    expect(shouldSendAdvance("queued", "not-a-real-timestamp", now)).toBe(true);
  });

  it("does not advance a working run whose lease is still live — this is the fix", () => {
    // Regression guard for the bug this file exists to fix: the workbench
    // used to POST /advance on every 2.5s tick for a "working" run too,
    // which is a guaranteed no-op (claim_creative_generation only reclaims
    // an *expired* lease) for the whole duration of every stage.
    const justUpdated = new Date(now - 5_000).toISOString();
    expect(shouldSendAdvance("working", justUpdated, now)).toBe(false);

    const midLease = new Date(now - GENERATION_LEASE_TIMEOUT_MS / 2).toISOString();
    expect(shouldSendAdvance("working", midLease, now)).toBe(false);
  });

  it("advances a working run once its lease could plausibly have expired (crash recovery)", () => {
    const justBeforeTimeout = new Date(now - (GENERATION_LEASE_TIMEOUT_MS - 1)).toISOString();
    expect(shouldSendAdvance("working", justBeforeTimeout, now)).toBe(false);

    const justAfterTimeout = new Date(now - (GENERATION_LEASE_TIMEOUT_MS + 1)).toISOString();
    expect(shouldSendAdvance("working", justAfterTimeout, now)).toBe(true);
  });

  it("fails open on an unparseable updated_at rather than stalling the run forever", () => {
    expect(shouldSendAdvance("working", "garbage", now)).toBe(true);
  });

  it("never advances a terminal state — polling should have already stopped by then", () => {
    for (const state of ["awaiting_approval", "ready", "needs_attention", "needs_rebase", "cancelled", "accepted"]) {
      expect(shouldSendAdvance(state, new Date(now - 10 * 60_000).toISOString(), now)).toBe(false);
    }
  });
});
