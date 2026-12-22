/**
 * Client-side polling policy for an in-progress generation run.
 *
 * The pipeline is advanced by the polling client itself (Vercel has no
 * durable background worker): a "queued" run needs a POST to `/advance` to
 * pick up the next stage, and `claim_creative_generation`'s lease recovery
 * (see supabase/migrations/20261026001108_creative_generation_pipeline.sql)
 * only reclaims a "working" run once its lease has actually expired.
 *
 * Before this existed, the workbench sent that POST on *every* 2.5s tick
 * for both "queued" and "working" states. While "working" and the lease is
 * still live, the claim is a guaranteed no-op (claim_creative_generation
 * finds no matching "queued" row) — a wasted request+function-invocation on
 * every tick for the whole duration of a stage (which can run tens of
 * seconds, since it may call a real AI/vision provider). This function is
 * the single place that decides when that POST is actually useful:
 * immediately when the run is "queued" (nothing is in flight), or once the
 * lease could plausibly have expired without a server-side write reaching
 * us (crash recovery) — never as a routine "still working?" nudge.
 */

/** Matches the lease duration granted in claim_creative_generation (110s), plus margin for clock skew and request latency. */
export const GENERATION_LEASE_MS = 110_000;
export const GENERATION_LEASE_GRACE_MS = 15_000;
export const GENERATION_LEASE_TIMEOUT_MS = GENERATION_LEASE_MS + GENERATION_LEASE_GRACE_MS;

export type PollableState = "queued" | "working" | string;

/**
 * @param state The run's current state, as returned by the status GET.
 * @param updatedAt The run's `updated_at`, ISO timestamp — set every time the
 *   server writes the row, including when a lease is granted.
 * @param now Current time in ms (injectable for tests).
 */
export function shouldSendAdvance(state: PollableState, updatedAt: string, now: number = Date.now()): boolean {
  if (state === "queued") return true;
  if (state !== "working") return false;
  const updatedAtMs = Date.parse(updatedAt);
  if (!Number.isFinite(updatedAtMs)) return true; // Unparseable timestamp: fail open rather than stall the run.
  return now - updatedAtMs > GENERATION_LEASE_TIMEOUT_MS;
}
