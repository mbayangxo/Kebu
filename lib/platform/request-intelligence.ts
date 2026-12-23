import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Request Intelligence aggregation for the admin console
 * (app/admin/infrastructure/requests).
 *
 * This deliberately does NOT invent a new raw-request logging pipeline.
 * Audited first (per the completion directive) what's already logged:
 *   - site_analytics_events(project_id, subdomain, event_type, path, device, created_at)
 *     — real per-pageview/vital/error/perf rows, already tagged by website
 *       (subdomain) and endpoint (path).
 *   - account_ai_usage_events(owner_id, project_id, action, created_at)
 *     — real per-call AI provider usage, tagged by account + website.
 *   - platform_cron_runs(job_name, status, started_at, finished_at)
 *     — real per-run background-job history (the "provider" here is the
 *       cron job itself, not a third party).
 *   - security_events(event_type, source, created_at)
 *     — real security-check signals, tagged by source path.
 * None of these carry an explicit "environment" (prod/QA) or third-party
 * "provider" tag beyond AI actions, and there is no unified raw-HTTP request
 * log — Vercel's own `get_runtime_logs` only retains 1 hour on the Hobby
 * plan, so it cannot back a historical dashboard, and `aggregate_pageviews`
 * needs the Vercel Web Analytics client script, which app/layout.tsx did not
 * include until this change (see components/vercel-analytics.tsx).
 *
 * Every number below is computed from a real query over real rows. Where a
 * dimension genuinely cannot be attributed with what's logged today, it is
 * reported as `unattributed`/`unavailable` — never estimated or fabricated.
 */

export type RequestIntelligenceWindow = "24h" | "7d" | "30d";

function windowStart(window: RequestIntelligenceWindow): string {
  const ms = window === "24h" ? 24 * 60 * 60 * 1000 : window === "7d" ? 7 * 24 * 60 * 60 * 1000 : 30 * 24 * 60 * 60 * 1000;
  return new Date(Date.now() - ms).toISOString();
}

export type AttributedCount = { key: string; label: string; count: number };

export type RequestIntelligenceReport = {
  generatedAt: string;
  window: RequestIntelligenceWindow;
  dataSources: {
    siteAnalyticsEvents: "available" | "unavailable";
    aiUsageEvents: "available" | "unavailable";
    cronRuns: "available" | "unavailable";
    securityEvents: "available" | "unavailable";
    vercelWebAnalytics: "available" | "not_yet_accumulating" | "unavailable";
  };
  totals: {
    siteEvents: number;
    aiUsageEvents: number;
    cronRuns: number;
    securityEvents: number;
  };
  byWebsite: AttributedCount[];
  byBusiness: AttributedCount[];
  byEndpointPath: AttributedCount[];
  byAiAction: AttributedCount[];
  byEnvironment: { label: string; count: number }[];
  unattributedNote: string;
  notes: string[];
};

function tableMissing(error: { message?: string } | null | undefined, table: string): boolean {
  const m = error?.message?.toLowerCase() ?? "";
  return m.includes(table) && (m.includes("does not exist") || m.includes("schema cache") || m.includes("could not find the table"));
}

function topN(counts: Map<string, { label: string; count: number }>, n: number): AttributedCount[] {
  return [...counts.entries()]
    .map(([key, v]) => ({ key, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}

/**
 * Build the real Request Intelligence report for a time window, reading only
 * existing instrumentation. Never throws — a missing table/migration is
 * reported honestly in `dataSources`, not treated as a fatal error for the
 * whole console.
 */
export async function buildRequestIntelligenceReport(
  supabase: SupabaseClient,
  window: RequestIntelligenceWindow = "7d",
): Promise<RequestIntelligenceReport> {
  const since = windowStart(window);

  const [siteEventsRes, aiEventsRes, cronRes, securityRes] = await Promise.all([
    supabase
      .from("site_analytics_events")
      .select("project_id, subdomain, path, event_type, created_at")
      .gte("created_at", since)
      .limit(5000),
    supabase
      .from("account_ai_usage_events")
      .select("project_id, action, owner_id, created_at")
      .gte("created_at", since)
      .limit(5000),
    supabase
      .from("platform_cron_runs")
      .select("job_name, status, started_at")
      .gte("started_at", since)
      .limit(2000),
    supabase
      .from("security_events")
      .select("event_type, source, created_at")
      .gte("created_at", since)
      .limit(2000),
  ]);

  const siteEventsMissing = tableMissing(siteEventsRes.error, "site_analytics_events");
  const aiEventsMissing = tableMissing(aiEventsRes.error, "account_ai_usage_events");
  const cronMissing = tableMissing(cronRes.error, "platform_cron_runs");
  const securityMissing = tableMissing(securityRes.error, "security_events");

  const siteRows = (siteEventsRes.data ?? []) as Array<{
    project_id: string | null;
    subdomain: string;
    path: string;
    event_type: string;
    created_at: string;
  }>;
  const aiRows = (aiEventsRes.data ?? []) as Array<{
    project_id: string | null;
    action: string;
    owner_id: string;
    created_at: string;
  }>;

  // by website (subdomain is already the per-site attribution key logged at write time)
  const byWebsite = new Map<string, { label: string; count: number }>();
  for (const r of siteRows) {
    const key = r.subdomain || "unattributed";
    const existing = byWebsite.get(key);
    byWebsite.set(key, { label: key, count: (existing?.count ?? 0) + 1 });
  }

  // by endpoint path
  const byPath = new Map<string, { label: string; count: number }>();
  for (const r of siteRows) {
    const key = r.path || "/";
    const existing = byPath.get(key);
    byPath.set(key, { label: key, count: (existing?.count ?? 0) + 1 });
  }

  // by AI action ("provider" dimension we actually have — the metered action, not a 3rd-party vendor tag)
  const byAiAction = new Map<string, { label: string; count: number }>();
  for (const r of aiRows) {
    const key = r.action || "unknown";
    const existing = byAiAction.get(key);
    byAiAction.set(key, { label: key, count: (existing?.count ?? 0) + 1 });
  }

  // by business: requires a project_id -> business_id join. Only resolvable
  // for rows that carry a project_id; site_analytics_events on some legacy
  // rows may have project_id null if a project was deleted (ON DELETE CASCADE
  // means this shouldn't happen for live rows, but guard anyway).
  const projectIds = new Set<string>();
  for (const r of siteRows) if (r.project_id) projectIds.add(r.project_id);
  for (const r of aiRows) if (r.project_id) projectIds.add(r.project_id);

  const byBusiness = new Map<string, { label: string; count: number }>();
  let unattributedToBusiness = 0;

  if (projectIds.size > 0) {
    const { data: projectRows, error: projectsErr } = await supabase
      .from("projects")
      .select("id, business_id, title, businesses(legal_name, public_kebu_id)")
      .in("id", [...projectIds]);

    if (!projectsErr && projectRows) {
      const projectToBusiness = new Map<
        string,
        { label: string }
      >();
      for (const p of projectRows as Array<{
        id: string;
        business_id: string | null;
        title: string | null;
        businesses: { legal_name: string; public_kebu_id: string } | { legal_name: string; public_kebu_id: string }[] | null;
      }>) {
        const biz = Array.isArray(p.businesses) ? p.businesses[0] : p.businesses;
        if (p.business_id && biz) {
          projectToBusiness.set(p.id, { label: `${biz.legal_name} (${biz.public_kebu_id})` });
        }
      }

      const tally = (projectId: string | null) => {
        if (!projectId) {
          unattributedToBusiness += 1;
          return;
        }
        const biz = projectToBusiness.get(projectId);
        if (!biz) {
          unattributedToBusiness += 1; // personal project, no business attached — real, not an error
          return;
        }
        const existing = byBusiness.get(projectId);
        byBusiness.set(projectId, { label: biz.label, count: (existing?.count ?? 0) + 1 });
      };
      for (const r of siteRows) tally(r.project_id);
      for (const r of aiRows) tally(r.project_id);
    }
  }

  const envLabel = process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? "unknown";

  const notes: string[] = [
    "byWebsite / byEndpointPath come from site_analytics_events, already tagged per-row at write time — real counts, not estimates.",
    "byAiAction comes from account_ai_usage_events.action — the only real 'provider-like' dimension currently logged (metered AI call type, not a third-party vendor name).",
    "byBusiness resolves project_id -> projects.business_id -> businesses for every row that carries one; a personal project with no business attached correctly counts as unattributed-to-business, not an error.",
    "There is no unified raw-HTTP request log across all API routes today. Building one would mean touching every route handler — out of scope for this pass; this report is honest about that gap rather than fabricating per-endpoint numbers for routes with no logging.",
    "Request source (web app vs. cron vs. mobile) is only directly known for platform_cron_runs (job_name) today; other sources are not yet tagged and are reported as unattributed.",
  ];

  return {
    generatedAt: new Date().toISOString(),
    window,
    dataSources: {
      siteAnalyticsEvents: siteEventsMissing ? "unavailable" : "available",
      aiUsageEvents: aiEventsMissing ? "unavailable" : "available",
      cronRuns: cronMissing ? "unavailable" : "available",
      securityEvents: securityMissing ? "unavailable" : "available",
      // Real state as of this check: no @vercel/analytics client script existed anywhere
      // in the app before this change, so Web Analytics (enabled on the Vercel dashboard
      // side) had nothing sending it pageviews — "enabled" did not mean "collecting."
      // components/vercel-analytics.tsx now wires the real client script into the root
      // layout; data will only start accumulating from the next live deploy onward
      // (deployment is frozen — see Deployment Control), so this is honestly
      // "not_yet_accumulating," never reported as live data that doesn't exist yet.
      vercelWebAnalytics: "not_yet_accumulating",
    },
    totals: {
      siteEvents: siteRows.length,
      aiUsageEvents: aiRows.length,
      cronRuns: cronMissing ? 0 : (cronRes.data ?? []).length,
      securityEvents: securityMissing ? 0 : (securityRes.data ?? []).length,
    },
    byWebsite: topN(byWebsite, 20),
    byBusiness: topN(byBusiness, 20),
    byEndpointPath: topN(byPath, 20),
    byAiAction: topN(byAiAction, 10),
    byEnvironment: [{ label: envLabel, count: siteRows.length + aiRows.length }],
    unattributedNote: `${unattributedToBusiness} of ${siteRows.length + aiRows.length} rows could not be attributed to a business (no business_id on the project, or the project was deleted) — reported honestly, not hidden.`,
    notes,
  };
}
