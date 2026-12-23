import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { customDomainDnsTarget, buildDnsInstructions, normalizeHostname, validateCustomHostname } from "@/lib/create/dns-target";
import {
  provisionCustomDomainOnHosting,
  removeCustomDomainFromHosting,
  hostingDomainAutoProvisionEnabled,
} from "@/lib/create/vercel-domains";
import { assertProjectPlanLimit } from "@/lib/billing/enforce-limits";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const addDomainSchema = z.object({
  hostname: z.string().trim().min(3).max(253),
  isPrimary: z.boolean().optional().default(true),
  provider: z.enum(["manual", "namecheap", "kebu"]).optional().default("manual"),
});

async function assertOwnedOrCollabProject(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  userId: string,
  email: string | null | undefined,
  projectId: string,
) {
  const access = await assertProjectEditorAccess(supabase, {
    userId,
    email,
    projectId,
    select: "id, owner_id, subdomain",
    action: "domains",
  });
  if (!access) return null;
  return {
    project: access.project as { id: string; owner_id: string; subdomain: string | null },
    db: dbForProjectAccess(supabase, access.via),
  };
}

export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const owned = await assertOwnedOrCollabProject(supabase, user.id, user.email, projectId);
  if (!owned) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const { project, db } = owned;

  const { data: domains, error } = await db
    .from("site_domains")
    .select(
      "id, hostname, status, verified, is_primary, dns_target, provider, verified_at, last_check_at, last_error, created_at",
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      {
        error: error.message.includes("does not exist")
          ? "Custom domains table missing. Apply migration 015."
          : "Could not load domains.",
        detail: sanitizeApiError(error.message),
      },
      { status: 500 },
    );
  }

  const subdomain = project.subdomain ?? "";
  const domainsWithTarget = await Promise.all(
    (domains ?? []).map(async (d) => {
      const resolved = customDomainDnsTarget(subdomain);
      const patch: Record<string, unknown> = { dns_target: resolved };
      if (d.last_error && String(d.last_error).toLowerCase().includes("kebu.africa")) {
        patch.last_error = null;
        patch.status = d.status === "failed" ? "pending" : d.status;
      }
      if (d.dns_target !== resolved || patch.last_error === null) {
        await db.from("site_domains").update(patch).eq("id", d.id);
      }
      return { ...d, ...patch, dns_target: resolved };
    }),
  );

  const primary = domainsWithTarget.find((d) => d.is_primary) ?? domainsWithTarget[0] ?? null;
  const dnsTarget = subdomain ? customDomainDnsTarget(subdomain) : null;
  const instructions =
    subdomain && primary
      ? buildDnsInstructions(subdomain, primary.hostname)
      : subdomain && dnsTarget
        ? {
            ...buildDnsInstructions(subdomain, "yourbrand.com"),
            hostname: "yourbrand.com",
          }
        : null;

  return NextResponse.json({
    domains: domainsWithTarget,
    subdomain,
    livePath: subdomain ? `/sites/${subdomain}` : null,
    instructions,
    dnsTarget,
  });
}

export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const owned = await assertOwnedOrCollabProject(supabase, user.id, user.email, projectId);
  if (!owned) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const { project, db } = owned;

  // Plan limits are keyed by the project's real owner (whose subscription tier applies),
  // never the acting collaborator.
  const planGate = await assertProjectPlanLimit(db, projectId, project.owner_id, "customDomain");
  if (!planGate.ok) {
    return NextResponse.json(
      { error: planGate.error, upgradeHint: planGate.upgradeHint, tier: planGate.tier },
      { status: 403 },
    );
  }

  if (!project.subdomain?.trim()) {
    return NextResponse.json(
      { error: "Choose your site address (subdomain slug) first — it links your custom domain to this project." },
      { status: 400 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = addDomainSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const hostname = normalizeHostname(parsed.data.hostname);
  const valid = validateCustomHostname(hostname);
  if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });

  const { data: taken } = await db
    .from("site_domains")
    .select("id, project_id")
    .eq("hostname", hostname)
    .maybeSingle();

  if (taken && taken.project_id !== projectId) {
    return NextResponse.json({ error: "This domain is connected to another Kebu site." }, { status: 409 });
  }

  const dnsTarget = customDomainDnsTarget(project.subdomain);

  if (parsed.data.isPrimary) {
    await db.from("site_domains").update({ is_primary: false }).eq("project_id", projectId);
  }

  const row = {
    project_id: projectId,
    hostname,
    dns_target: dnsTarget,
    provider: parsed.data.provider,
    status: "pending",
    verified: false,
    is_primary: parsed.data.isPrimary,
    last_error: null,
    updated_at: new Date().toISOString(),
  };

  const { data: domain, error } = taken
    ? await db.from("site_domains").update(row).eq("id", taken.id).select("*").single()
    : await db.from("site_domains").insert(row).select("*").single();

  if (error || !domain) {
    return NextResponse.json({ error: "Could not save domain.", detail: sanitizeApiError(error?.message) }, { status: 500 });
  }

  logCreate("domains.add", { userId: user.id, projectId, hostname });

  // Attach to Kebu hosting immediately (Shopify-style) — user never opens a hosting dashboard.
  const hosting = await provisionCustomDomainOnHosting(hostname);
  if (hosting.opsHint) {
    console.warn("[domains.add] hosting provision", hosting.opsHint);
  }

  return NextResponse.json({
    domain,
    instructions: buildDnsInstructions(project.subdomain, hostname),
    message: hosting.ok
      ? "Domain saved on this site. Add the CNAME at your registrar, then Verify — HTTPS is automatic."
      : hosting.detail,
    sslNote: hosting.detail,
    hostingAutoSsl: hostingDomainAutoProvisionEnabled(),
  });
}

const deleteSchema = z.object({ domainId: z.string().uuid() });

export async function DELETE(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const owned = await assertOwnedOrCollabProject(supabase, user.id, user.email, projectId);
  if (!owned) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const { db } = owned;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = deleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input." }, { status: 400 });
  }

  const { data: domain } = await db
    .from("site_domains")
    .select("id, hostname")
    .eq("id", parsed.data.domainId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!domain) {
    return NextResponse.json({ error: "Domain not found." }, { status: 404 });
  }

  // Detach hosting first. Keeping the database row on provider failure makes
  // cleanup retryable and prevents a stale hostname from becoming invisible.
  const hosting = await removeCustomDomainFromHosting(domain.hostname);
  if (!hosting.ok) {
    if (hosting.opsHint) console.warn("[domains.remove] hosting cleanup", hosting.opsHint);
    return NextResponse.json({ error: hosting.detail }, { status: 502 });
  }

  const { error } = await db
    .from("site_domains")
    .delete()
    .eq("id", parsed.data.domainId)
    .eq("project_id", projectId);

  if (error) {
    return NextResponse.json({ error: "Could not remove domain.", detail: sanitizeApiError(error.message) }, { status: 500 });
  }

  // Found and fixed as part of this session's domain-transfer/redirect work:
  // invalidateCustomDomainCache existed, was tested, and had NO real caller
  // anywhere in the app — a removed domain could keep resolving (serving the
  // old project's content) from the in-memory cache for up to its 60s TTL.
  const { invalidateCustomDomainCache } = await import("@/lib/create/resolve-custom-domain");
  invalidateCustomDomainCache(domain.hostname);

  logCreate("domains.remove", { userId: user.id, projectId, domainId: parsed.data.domainId });

  return NextResponse.json({ ok: true });
}
