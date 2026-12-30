import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * AI Independence — the real account-level and project-level AI
 * enable/disable toggle the owner's "KEBU — AI Independence, Professional
 * Autonomy and Platform Resilience" directive asks for (schema:
 * supabase/migrations/20261230010000_ai_independence_toggles.sql).
 *
 * ── Why this is not wired into lib/yande/gateway.ts itself ──────────────
 * `yandeChat()`/`yandeStructured()` are the real single chokepoint every
 * AI-touching feature already calls through. That is exactly where this
 * check belongs long-term — one `assertAiEnabled()` call at the top of
 * each, not a second copy re-implemented by every caller. It is not
 * placed there THIS round because `lib/yande/gateway.ts` is the file a
 * parallel agent is actively reconciling for the OpenAI provider-adapter
 * work dispatched the same round (see
 * docs/KEBU_AI_NATIVE_TRANSFORMATION_2026-12-29.md and the owner's
 * supplementary directive) — editing it here risked exactly the
 * same-file collision the task instructions warn against.
 *
 * Until that reconciliation lands, every caller of yandeChat/yandeStructured
 * must call `assertAiEnabled()` itself, first, using this one shared
 * function — never its own ad-hoc toggle check. `docs/audits/
 * KEBU-AI-INDEPENDENCE-TOGGLE.md` lists exactly which real call sites
 * already do this and which still don't, plus the two-line patch to land
 * in `gateway.ts` once it is safe to touch, after which every caller's own
 * explicit check becomes redundant defense-in-depth rather than the only
 * enforcement point.
 */

export class AiDisabledError extends Error {
  readonly scope: "account" | "project";
  constructor(scope: "account" | "project") {
    super(
      scope === "account"
        ? "AI is turned off for your account. Turn it back on in Account settings to use Yande."
        : "AI is turned off for this project. Turn it back on in Project settings to use Yande here."
    );
    this.name = "AiDisabledError";
    this.scope = scope;
  }
}

export type AiIndependenceCheck = {
  supabase: SupabaseClient;
  /** Null for an unauthenticated/system caller — only project scope is checked then. */
  userId: string | null;
  /** Omit when the call has no specific project yet (e.g. creating a new site). */
  projectId?: string | null;
  /** Require an explicit saved preference before optionally handing off to a provider. */
  requireConfirmedPreference?: boolean;
};

export type AiIndependenceStatus = { enabled: true } | { enabled: false; scope: "account" | "project" };

/**
 * Effective AI availability = account_enabled AND project_enabled (when a
 * project is given). Either level can turn AI off; neither can turn it
 * back on if the other is off — the more restrictive setting always wins.
 *
 * Fails OPEN to "enabled" on a lookup error, a missing row, or an
 * environment where the `ai_enabled` column does not exist yet (e.g. the
 * migration above has not run against this database) — this toggle must
 * never become a *new* way for AI features to break for everyone when
 * that isn't the actual intent. It fails CLOSED only on an explicit
 * `false` actually read back from the database, which is the only signal
 * that means "someone deliberately turned this off." Optional assisted workflows can require
 * a confirmed read and continue with native creation when that read is unavailable.
 */
export async function isAiEnabledForCaller(check: AiIndependenceCheck): Promise<AiIndependenceStatus> {
  if (check.userId) {
    const { data, error } = await check.supabase
      .from("user_profiles")
      .select("ai_enabled")
      .eq("id", check.userId)
      .maybeSingle();
    const enabled = (data as { ai_enabled?: boolean } | null)?.ai_enabled;
    if ((!error && enabled === false) || (check.requireConfirmedPreference && (error || enabled !== true))) {
      return { enabled: false, scope: "account" };
    }
  }

  if (check.projectId) {
    const { data, error } = await check.supabase
      .from("projects")
      .select("ai_enabled")
      .eq("id", check.projectId)
      .maybeSingle();
    const enabled = (data as { ai_enabled?: boolean } | null)?.ai_enabled;
    if ((!error && enabled === false) || (check.requireConfirmedPreference && (error || enabled !== true))) {
      return { enabled: false, scope: "project" };
    }
  }

  return { enabled: true };
}

/**
 * Throws `AiDisabledError` if AI is off at either level for this caller.
 * Call this before `yandeChat`/`yandeStructured` in every route that
 * invokes them, until the gateway itself enforces it centrally.
 */
export async function assertAiEnabled(check: AiIndependenceCheck): Promise<void> {
  const status = await isAiEnabledForCaller(check);
  if (!status.enabled) throw new AiDisabledError(status.scope);
}
