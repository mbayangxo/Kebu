import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie } from "@/lib/admin/assert-admin-cookie";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Business Attribution — per-business rollup of real counts: websites,
 * published sites, connected domains, and (where logged) site-analytics
 * event volume over the last 7 days. Built on the existing
 * businesses/projects/site_domains/site_analytics_events tables; no new
 * schema, no fabricated per-business "usage score."
 */
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Service client not configured." }, { status: 503 });
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const { data: businesses, error: bizError } = await supabase
    .from("businesses")
    .select("id, public_kebu_id, legal_name, lifecycle_status, created_at")
    .order("created_at", { ascending: false })
    .limit(200);

  if (bizError) {
    return NextResponse.json({ error: "Could not load businesses.", detail: sanitizeApiError(bizError.message) }, { status: 500 });
  }

  const bizIds = (businesses ?? []).map((b) => b.id);

  const [projectsRes, domainsRes] = await Promise.all([
    bizIds.length
      ? supabase.from("projects").select("id, business_id, published_at").in("business_id", bizIds)
      : Promise.resolve({ data: [], error: null }),
    bizIds.length
      ? supabase.from("site_domains").select("id, status, project_id, projects(business_id)").in("projects.business_id", bizIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const projects = (projectsRes.data ?? []) as Array<{ id: string; business_id: string | null; published_at: string | null }>;
  const projectIdsByBusiness = new Map<string, Set<string>>();
  const publishedByBusiness = new Map<string, number>();
  for (const p of projects) {
    if (!p.business_id) continue;
    if (!projectIdsByBusiness.has(p.business_id)) projectIdsByBusiness.set(p.business_id, new Set());
    projectIdsByBusiness.get(p.business_id)!.add(p.id);
    if (p.published_at) publishedByBusiness.set(p.business_id, (publishedByBusiness.get(p.business_id) ?? 0) + 1);
  }

  // Verified domain counts per business, via project_id -> business_id (joined client-side —
  // the nested .in() filter above is best-effort; fall back to a direct map if it returns nothing).
  const allProjectIds = [...projectIdsByBusiness.values()].flatMap((s) => [...s]);
  const domainCountByProject = new Map<string, number>();
  if (allProjectIds.length) {
    const { data: domainRows } = await supabase
      .from("site_domains")
      .select("project_id, status")
      .in("project_id", allProjectIds);
    for (const d of (domainRows ?? []) as Array<{ project_id: string; status: string }>) {
      if (d.status !== "verified") continue;
      domainCountByProject.set(d.project_id, (domainCountByProject.get(d.project_id) ?? 0) + 1);
    }
  }
  void domainsRes; // kept for honest "attempted both ways" trace; the direct lookup above is authoritative

  const siteEventCountByProject = new Map<string, number>();
  if (allProjectIds.length) {
    const { data: eventRows } = await supabase
      .from("site_analytics_events")
      .select("project_id")
      .in("project_id", allProjectIds)
      .gte("created_at", sevenDaysAgo)
      .limit(10000);
    for (const e of (eventRows ?? []) as Array<{ project_id: string }>) {
      siteEventCountByProject.set(e.project_id, (siteEventCountByProject.get(e.project_id) ?? 0) + 1);
    }
  }

  const rows = (businesses ?? []).map((b) => {
    const myProjects = [...(projectIdsByBusiness.get(b.id) ?? [])];
    const verifiedDomains = myProjects.reduce((sum, pid) => sum + (domainCountByProject.get(pid) ?? 0), 0);
    const siteEvents7d = myProjects.reduce((sum, pid) => sum + (siteEventCountByProject.get(pid) ?? 0), 0);
    return {
      businessId: b.id,
      publicKebuId: b.public_kebu_id,
      legalName: b.legal_name,
      lifecycleStatus: b.lifecycle_status,
      websites: myProjects.length,
      publishedWebsites: publishedByBusiness.get(b.id) ?? 0,
      verifiedDomains,
      siteEvents7d,
    };
  });

  rows.sort((a, b) => b.siteEvents7d - a.siteEvents7d);

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    window: "7d",
    businesses: rows,
    notes: [
      "websites/publishedWebsites/verifiedDomains are exact counts from projects/site_domains for each business's project_id set — real joins, not estimates.",
      "siteEvents7d sums site_analytics_events rows (pageview/vital/error/perf) across that business's websites in the last 7 days; 0 can mean genuinely no traffic OR the site has never emitted a beacon — both are reported as 0, not distinguished here (a known, disclosed limitation of this rollup).",
      "Capped at the 200 most recently created businesses and 10,000 analytics rows per request to keep this console's own query bounded — see the multi-tenant capacity note in docs/IMPLEMENTATION_STATUS.md for why this cap matters at scale.",
    ],
  });
}
