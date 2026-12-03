/**
 * Shared constant for Liguey's monthly Yande applicant-insight cap
 * (enforced by `liguey_reserve_ai_generation`, migration
 * 20261020002000_liguey_yande_applicant_insight.sql). Centralized so the
 * route that spends generations and the route that reports remaining
 * quota never drift apart on the limit's value.
 */
export const LIGUEY_AI_MONTHLY_LIMIT = Number(process.env.LIGUEY_AI_MONTHLY_LIMIT || 50);

/** The UTC calendar-month key `liguey_ai_usage.month_start` is keyed on, as `YYYY-MM-01`. */
export function currentAiUsageMonthStart(now: Date = new Date()): string {
  const monthStart = new Date(now);
  monthStart.setUTCDate(1);
  return monthStart.toISOString().slice(0, 10);
}
