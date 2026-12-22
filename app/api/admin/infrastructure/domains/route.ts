import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie } from "@/lib/admin/assert-admin-cookie";
import { hostingDomainAutoProvisionEnabled } from "@/lib/create/vercel-domains";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

/**
 * Domain Center — the real central domain registry (public.site_domains),
 * extended here with business/project ownership for an owner-facing admin
 * view. This does not add a second domain table or verification mechanism;
 * it reads the same site_domains rows app/api/projects/[id]/domains and the
 * public-site middleware already use, and the same
 * provisionCustomDomainOnHosting/verifyDomainPointsToKebu code paths that
 * actually perform DNS/SSL provisioning (see lib/create/vercel-domains.ts,
 * lib/create/custom-domains.ts) — never re-implemented here.
 */
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Service client not configured." }, { status: 503 });
  }

  const { data: domains, error } = await supabase
    .from("site_domains")
    .select(
      "id, hostname, status, is_primary, provider, verified_at, last_check_at, last_error, created_at, project_id, projects(id, title, subdomain, owner_id, business_id, businesses(legal_name, public_kebu_id))",
    )
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    return NextResponse.json(
      { error: error.message.includes("does not exist") ? "Custom domains table missing. Apply migration 015." : "Could not load domains.", detail: sanitizeApiError(error.message) },
      { status: 500 },
    );
  }

  type DomainJoinProject = {
    id: string;
    title: string | null;
    subdomain: string | null;
    owner_id: string;
    business_id: string | null;
    businesses: { legal_name: string; public_kebu_id: string } | { legal_name: string; public_kebu_id: string }[] | null;
  };
  type DomainRow = {
    id: string;
    hostname: string;
    status: string;
    is_primary: boolean;
    provider: string;
    verified_at: string | null;
    last_check_at: string | null;
    last_error: string | null;
    created_at: string;
    project_id: string;
    projects: DomainJoinProject | DomainJoinProject[] | null;
  };
  const rows = (domains ?? []) as unknown as DomainRow[];

  const enriched = rows.map((d) => {
    const project = Array.isArray(d.projects) ? d.projects[0] : d.projects;
    const biz = project ? (Array.isArray(project.businesses) ? project.businesses[0] : project.businesses) : null;
    return {
      id: d.id,
      hostname: d.hostname,
      status: d.status,
      isPrimary: d.is_primary,
      provider: d.provider,
      verifiedAt: d.verified_at,
      lastCheckAt: d.last_check_at,
      lastError: d.last_error,
      createdAt: d.created_at,
      website: project?.subdomain ?? null,
      projectTitle: project?.title ?? null,
      businessName: biz?.legal_name ?? null,
      businessKebuId: biz?.public_kebu_id ?? null,
    };
  });

  const byStatus = { verified: 0, pending: 0, failed: 0 } as Record<string, number>;
  for (const d of enriched) byStatus[d.status] = (byStatus[d.status] ?? 0) + 1;

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    total: enriched.length,
    byStatus,
    domains: enriched,
    hostingAutoSsl: hostingDomainAutoProvisionEnabled(),
    notes: [
      "Every row here is a real site_domains record — the same table the per-project Domains panel and middleware.ts's custom-host routing use.",
      "SSL is provisioned automatically on Kebu's shared Vercel project when hostingAutoSsl is true (VERCEL_TOKEN + VERCEL_PROJECT_ID set) — see lib/create/vercel-domains.ts. No per-tenant Vercel project is ever created.",
      "Domain transfer (app/api/projects/[id]/domains/[domainId]/transfer) and hostname->hostname redirects (app/api/projects/[id]/domains/[domainId]/redirect) are now implemented — neither requires a DNS or Vercel change: the CNAME target is a constant and every tenant's custom domain already shares one Vercel project, so a transfer is a single project_id UPDATE and a redirect is a 301 issued in middleware.ts before the site-content rewrite.",
    ],
  });
}
