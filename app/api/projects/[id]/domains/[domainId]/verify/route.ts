import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { customDomainDnsTarget, buildDnsInstructions } from "@/lib/create/dns-target";
import { verifyDomainPointsToKebu } from "@/lib/create/custom-domains";
import { provisionCustomDomainOnHosting, hostingDomainAutoProvisionEnabled } from "@/lib/create/vercel-domains";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; domainId: string }> };

/** Verify DNS points custom domain at this project's Kebu subdomain. */
export async function POST(_req: Request, { params }: Params) {
  const limited = builderRateLimit(_req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, domainId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, subdomain",
    action: "domain-verify",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);

  const { data: domain } = await db
    .from("site_domains")
    .select("id, hostname, dns_target, project_id")
    .eq("id", domainId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!domain) {
    return NextResponse.json({ error: "Domain not found." }, { status: 404 });
  }

  const subdomain = project.subdomain ?? "";
  const expected = customDomainDnsTarget(subdomain || "site");

  if (domain.dns_target !== expected) {
    await db.from("site_domains").update({ dns_target: expected }).eq("id", domainId);
  }

  const check = await verifyDomainPointsToKebu(domain.hostname);
  const now = new Date().toISOString();

  const { data: updated, error } = await db
    .from("site_domains")
    .update({
      status: check.ok ? "verified" : "failed",
      verified: check.ok,
      verified_at: check.ok ? now : null,
      last_check_at: now,
      last_error: check.ok ? null : check.detail,
      updated_at: now,
    })
    .eq("id", domainId)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json({ error: "Could not update domain.", detail: sanitizeApiError(error?.message) }, { status: 500 });
  }

  // A status flip (pending <-> verified/failed) changes what the public
  // middleware routing decision for this hostname should be — invalidate
  // the in-memory cache so it takes effect immediately, not after its TTL.
  const { invalidateCustomDomainCache } = await import("@/lib/create/resolve-custom-domain");
  invalidateCustomDomainCache(domain.hostname);

  logCreate(check.ok ? "domains.verified" : "domains.verify_failed", {
    userId: user.id,
    projectId,
    hostname: domain.hostname,
  });

  let sslNote: string | null = null;
  // Always try to attach hosting (even if DNS not ready yet) so SSL can issue as soon as CNAME propagates.
  const hosting = await provisionCustomDomainOnHosting(domain.hostname);
  if (hosting.opsHint) {
    console.warn("[domains.verify] hosting provision", hosting.opsHint);
  }
  if (check.ok) {
    sslNote = hosting.ok
      ? hosting.detail
      : hosting.detail ||
        "DNS is correct, but hosting is not attached yet — the custom domain may still show an error until this finishes.";
  } else if (hosting.ok) {
    sslNote = "Kebu prepared HTTPS. Finish DNS (CNAME www → cname.vercel-dns.com), then Verify again.";
  }

  return NextResponse.json({
    domain: updated,
    ok: check.ok,
    detail: check.detail,
    liveUrl: check.ok && hosting.ok ? `https://www.${domain.hostname}` : check.ok ? null : null,
    sslNote,
    hostingOk: hosting.ok,
    hostingAutoSsl: hostingDomainAutoProvisionEnabled(),
    instructions: check.ok ? null : buildDnsInstructions(subdomain, domain.hostname),
  });
}
