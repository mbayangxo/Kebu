import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { assertBusinessEditor } from "@/lib/create/business-access";
import { ensurePortfolioOwnerBusiness } from "@/lib/create/ensure-portfolio-business";
import {
  ensurePortfolioSitesForUser,
  findPortfolioProject,
  PORTFOLIO_SITES,
} from "@/lib/create/portfolio-sites";
import { isPortfolioOwnerEmail } from "@/lib/create/portfolio-owner";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { builderRateLimit } from "@/lib/api-guard";
import { kebuAfricaSiteUrl, kebuSitePreviewPath } from "@/lib/create/site-urls";

export const dynamic = "force-dynamic";

function forbidOthers() {
  return NextResponse.json(
    {
      error: "These sites are private to the owner account. Use shared templates in Kebu Builder instead.",
      allowed: false,
    },
    { status: 403 },
  );
}

async function listPortfolioSites(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  userId: string,
) {
  return Promise.all(PORTFOLIO_SITES.map(async site => {
    const found = await findPortfolioProject(supabase, userId, site.key);
    const subdomain = typeof found?.subdomain === "string" ? found.subdomain : null;
    return {
      key: site.key, title: site.title, projectId: found?.id ?? null, subdomain,
      status: found?.status ?? null,
      editorUrl: found?.id ? `/create/${found.id}` : null,
      previewPath: kebuSitePreviewPath(subdomain),
      kebuAfricaUrl: kebuAfricaSiteUrl(subdomain),
    };
  }));
}

/** Listing brand sites never provisions projects or changes publication. */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  if (!isPortfolioOwnerEmail(user.email)) return NextResponse.json({ allowed: false, sites: [] });
  return NextResponse.json({ allowed: true, sites: await listPortfolioSites(supabase, user.id) });
}

/** Create missing brand drafts for the allowlisted owner. */
export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  if (!isPortfolioOwnerEmail(user.email)) {
    logCreate("projects.portfolio_denied", { userId: user.id, email: user.email ?? null });
    return forbidOthers();
  }

  const biz = await ensurePortfolioOwnerBusiness(supabase, user.id);
  if ("error" in biz) {
    return NextResponse.json({ error: biz.error, detail: sanitizeApiError(biz.detail) }, { status: 500 });
  }

  let businessId = biz.businessId;
  try {
    const body = await req.json().catch(() => ({}));
    if (body && typeof body === "object" && typeof (body as { businessId?: string }).businessId === "string") {
      businessId = (body as { businessId: string }).businessId;
    }
  } catch {
    /* empty body ok */
  }

  const access = await assertBusinessEditor(supabase, businessId, user.id);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  const result = await ensurePortfolioSitesForUser({ supabase, user, businessId, draftOnly: true });

  logCreate("projects.portfolio_ensured", {
    userId: user.id,
    businessId,
    created: result.created.map((c) => c.key),
    existing: result.existing.map((e) => e.key),
  });

  const sites = await listPortfolioSites(supabase, user.id);

  return NextResponse.json({
    ok: result.errors.length === 0,
    allowed: true,
    sites,
    errors: result.errors,
    message:
      result.errors.length === 0
        ? "Brand drafts are ready in My Sites."
        : "Some drafts could not be created. Check the details and retry.",
  });
}
