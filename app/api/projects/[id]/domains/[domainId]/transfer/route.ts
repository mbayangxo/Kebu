import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { invalidateCustomDomainCache } from "@/lib/create/resolve-custom-domain";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; domainId: string }> };

const transferSchema = z.object({ toProjectId: z.string().uuid() });

/**
 * Domain transfer: move a verified (or pending) hostname from this project
 * to another the SAME caller controls. Deliberately NOT a DNS/SSL
 * operation — see supabase/migrations/20261222060000_site_domain_redirects.sql's
 * header comment: the CNAME target is a constant, and every tenant's custom
 * domain is already attached to the ONE shared Vercel project
 * (lib/create/vercel-domains.ts), so transferring is purely a
 * site_domains.project_id UPDATE plus a routing-cache invalidation.
 */
export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, domainId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }
  if (!domainId || !/^[0-9a-f-]{36}$/i.test(domainId)) {
    return NextResponse.json({ error: "Invalid domain id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = transferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "A destination project id is required." }, { status: 400 });
  }
  const { toProjectId } = parsed.data;

  if (toProjectId === projectId) {
    return NextResponse.json({ error: "This domain is already on that project." }, { status: 400 });
  }

  // Caller must control BOTH ends — otherwise this would let anyone move a
  // domain into a project they don't own just by guessing its id.
  const fromAccess = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, subdomain",
    action: "domain-transfer-from",
  });
  if (!fromAccess) return NextResponse.json({ error: "Project not found." }, { status: 404 });

  const toAccess = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: toProjectId,
    select: "id, owner_id, subdomain",
    action: "domain-transfer-to",
  });
  if (!toAccess) {
    return NextResponse.json({ error: "You don't have access to the destination website." }, { status: 404 });
  }

  const db = dbForProjectAccess(supabase, fromAccess.via);

  const { data: domain } = await db
    .from("site_domains")
    .select("id, hostname, status, is_primary, project_id")
    .eq("id", domainId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!domain) {
    return NextResponse.json({ error: "Domain not found on this website." }, { status: 404 });
  }

  // Keep "exactly one primary domain per project" intact at the destination:
  // become primary only if the destination has no domain of its own yet.
  const { count: destinationDomainCount } = await db
    .from("site_domains")
    .select("id", { count: "exact", head: true })
    .eq("project_id", toProjectId);

  const becomesPrimary = !destinationDomainCount || destinationDomainCount === 0;
  // No cleanup needed on the source project: the row is moving away
  // entirely, so the old project is simply left with one fewer domain
  // (possibly zero), which is a valid, already-handled state everywhere
  // else (see app/api/projects/[id]/domains/route.ts GET's `?? null` primary fallback).

  const now = new Date().toISOString();
  const { data: updated, error } = await db
    .from("site_domains")
    .update({ project_id: toProjectId, is_primary: becomesPrimary, updated_at: now })
    .eq("id", domainId)
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Could not transfer domain.", detail: sanitizeApiError(error?.message) },
      { status: 500 },
    );
  }

  // Routing (middleware.ts -> resolveSubdomainForCustomHost) must reflect
  // the new owner immediately, not after the in-memory cache's 60s TTL.
  invalidateCustomDomainCache(domain.hostname);

  logCreate("domains.transfer", {
    userId: user.id,
    fromProjectId: projectId,
    toProjectId,
    domainId,
    hostname: domain.hostname,
  });

  return NextResponse.json({
    domain: updated,
    message: `${domain.hostname} now serves ${toAccess.project.subdomain ?? "the destination website"} instead of ${fromAccess.project.subdomain ?? "this website"}. No DNS change needed — the CNAME target never varies per website.`,
  });
}
