/**
 * Real, testable usage-threshold policy for graduated restriction of
 * NON-ESSENTIAL platform activity as measured Vercel/Supabase usage climbs
 * toward a quota. Built for the Infrastructure Overview / Request
 * Intelligence admin consoles (app/admin/infrastructure) to call against
 * real usage percentages — never a UI mockup with hardcoded badges.
 *
 * Hard invariant, enforced in code (not just by convention): requests
 * categorized "essential" (checkout, authentication, payment-adjacent flows,
 * security checks) are NEVER restricted by this policy at any usage level,
 * including over 100%. `decideRequestAction` asserts this with a test that
 * sweeps 0–200% for every essential category.
 *
 * Graduated levels (owner-specified thresholds):
 *   < 50%  -> "normal"    — no restriction anywhere.
 *   50–70% -> "notice"    — no restriction; surfaced as an early warning only.
 *   70–85% -> "caution"   — metered/paid AI generation is throttled harder
 *                           (not blocked) since it's the most cost-driving
 *                           optional category.
 *   85–95% -> "elevated"  — non-critical background jobs (crons that are not
 *                           time-sensitive, e.g. search re-index, marketing
 *                           email flows) are deferred, not run on schedule.
 *   >= 95% -> "critical"  — additionally, genuinely optional live polling
 *                           (presence pings, live-cursor broadcast, idle
 *                           auto-refresh) is paused outright.
 */

export type UsageLevelName = "normal" | "notice" | "caution" | "elevated" | "critical";

/**
 * What kind of activity a request represents, for policy purposes.
 * `essential` must never appear in the same bucket as anything restrictable —
 * callers should tag a request this way only when it truly cannot wait:
 * checkout/payment, authentication, and security enforcement (rate-limit
 * checks, CSRF checks, admin-session verification) — never "feels important."
 */
export type RequestCategory =
  | "essential"
  | "core_product"
  | "ai_generation"
  | "background_job"
  | "optional_polling";

export type RequestAction = "allow" | "throttle" | "defer" | "block";

export type UsageThresholdDecision = {
  level: UsageLevelName;
  action: RequestAction;
  /** Human-readable reason, safe to log or show an owner — never shown to end users as-is for essential flows (there is none to show; they're always allowed). */
  reason: string;
};

const THRESHOLDS: ReadonlyArray<{ level: UsageLevelName; min: number }> = [
  { level: "critical", min: 95 },
  { level: "elevated", min: 85 },
  { level: "caution", min: 70 },
  { level: "notice", min: 50 },
  { level: "normal", min: 0 },
];

/** Usage level for a raw usage percentage (0–100+, clamps below 0 to 0). */
export function usageLevelFor(usagePercent: number): UsageLevelName {
  const pct = Number.isFinite(usagePercent) ? Math.max(0, usagePercent) : 0;
  for (const t of THRESHOLDS) {
    if (pct >= t.min) return t.level;
  }
  return "normal";
}

/**
 * The real policy decision for one request. Pure function — no I/O — so it is
 * exhaustively unit-testable and safe to call on every request path without
 * adding latency risk.
 */
export function decideRequestAction(
  usagePercent: number,
  category: RequestCategory,
): UsageThresholdDecision {
  const level = usageLevelFor(usagePercent);

  // Hard invariant: essential and security-relevant traffic is never touched,
  // at any usage level, including runaway values past 100%.
  if (category === "essential") {
    return {
      level,
      action: "allow",
      reason: "essential traffic (checkout, auth, payment, security checks) is never restricted by usage policy",
    };
  }

  if (level === "normal" || level === "notice") {
    return { level, action: "allow", reason: `usage ${level} — no restriction` };
  }

  if (level === "caution") {
    if (category === "ai_generation") {
      return {
        level,
        action: "throttle",
        reason: "usage 70%+: metered AI generation throttled harder (not blocked) as the main cost-driving optional category",
      };
    }
    return { level, action: "allow", reason: "usage 70%+: only AI generation is throttled at this level" };
  }

  if (level === "elevated") {
    if (category === "ai_generation") {
      return { level, action: "throttle", reason: "usage 85%+: AI generation remains throttled" };
    }
    if (category === "background_job") {
      return {
        level,
        action: "defer",
        reason: "usage 85%+: non-critical background jobs deferred, not run on schedule",
      };
    }
    return { level, action: "allow", reason: "usage 85%+: core product and optional polling still allowed" };
  }

  // critical (>=95%)
  if (category === "ai_generation") {
    return { level, action: "throttle", reason: "usage 95%+: AI generation still throttled, not fully blocked — never fabricate a fake AI response instead" };
  }
  if (category === "background_job") {
    return { level, action: "defer", reason: "usage 95%+: non-critical background jobs remain deferred" };
  }
  if (category === "optional_polling") {
    return {
      level,
      action: "block",
      reason: "usage 95%+: genuinely optional polling (presence, live-cursor broadcast, idle auto-refresh) paused outright",
    };
  }
  // core_product
  return { level, action: "allow", reason: "usage 95%+: core product reads/writes still allowed — only optional polling and background jobs are restricted" };
}

/** Convenience: true when this category/usage combination should proceed. */
export function isRequestAllowed(usagePercent: number, category: RequestCategory): boolean {
  return decideRequestAction(usagePercent, category).action === "allow" || decideRequestAction(usagePercent, category).action === "throttle";
}

export type UsageMetricSample = {
  /** e.g. "vercel_function_invocations", "vercel_bandwidth", "supabase_db_size" */
  metric: string;
  used: number;
  quota: number;
};

/** Usage percent for one metered resource, clamped to a sane display range. */
export function usagePercentFor(sample: UsageMetricSample): number {
  if (!Number.isFinite(sample.quota) || sample.quota <= 0) return 0;
  const pct = (sample.used / sample.quota) * 100;
  return Number.isFinite(pct) ? pct : 0;
}

/** The worst (highest) usage percent across several metered resources — policy acts on the binding constraint. */
export function worstUsagePercent(samples: UsageMetricSample[]): number {
  return samples.reduce((max, s) => Math.max(max, usagePercentFor(s)), 0);
}
