import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { normalizeHostname, validateCustomHostname } from "@/lib/create/dns-target";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { invalidateCustomDomainCache } from "@/lib/create/resolve-custom-domain";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; domainId: string }> };

const redirectSchema = z.object({ toHostname: z.string().trim().min(3).max(253) });

async function loadDomainForAccess(
  supabase: Awaited<ReturnType<typeof import("@/lib/supabase/server").createClient>>,
  userId: string,
  email: string | null | undefined,
  projectId: string,
  domainId: string,
) {
  const access = await assertProjectEditorAccess(supabase, {
    userId,
    email,
    projectId,
    select: "id, owner_id, subdomain",
    action: "domain-redirect",
  });
  if (!access) return null;
  const db = dbForProjectAccess(supabase, access.via);
  const { data: domain } = await db
    .from("site_domains")
    .select("id, hostname, status, redirect_to_hostname, project_id")
    .eq("id", domainId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (!domain) return null;
  return { db, domain };
}

/**
 * Set a verified domain to 301-redirect to another hostname the SAME
 * caller controls, instead of serving its project's content. The
 * destination must be a hostname the caller already has an editor-accessible,
 * VERIFIED site_domains row for — somewhere in their own account, any
 * project — never an arbitrary external URL. Without that check this
 * endpoint would be a generic open redirector (serious abuse/phishing risk
 * for a route that issues a real 301 from a domain Kebu's shared Vercel
 * project serves).
 */
export async function PUT(req: Request, { params }: Params) {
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
  const parsed = redirectSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "A destination hostname is required." }, { status: 400 });
  }

  const toHostname = normalizeHostname(parsed.data.toHostname);
  const valid = validateCustomHostname(toHostname);
  if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400 });

  const loaded = await loadDomainForAccess(supabase, user.id, user.email, projectId, domainId);
  if (!loaded) return NextResponse.json({ error: "Domain not found on this website." }, { status: 404 });
  const { domain } = loaded;

  if (toHostname === domain.hostname) {
    return NextResponse.json({ error: "A domain cannot redirect to itself." }, { status: 400 });
  }

  // Confirm the caller controls the DESTINATION too: it must be another of
  // their own verified domains (any project). We look it up by hostname
  // across the whole table (service-adjacent lookup, same pattern as the
  // existing "is this hostname already taken" check in domains/route.ts),
  // then re-run the same editor-access check against ITS project.
  const { data: targetRow } = await supabase
    .from("site_domains")
    .select("id, project_id, status")
    .eq("hostname", toHostname)
    .maybeSingle();

  if (!targetRow || targetRow.status !== "verified") {
    return NextResponse.json(
      { error: "The destination domain must already be a verified domain in your own account." },
      { status: 400 },
    );
  }

  const targetAccess = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: targetRow.project_id,
    select: "id",
    action: "domain-redirect-target",
  });
  if (!targetAccess) {
    return NextResponse.json(
      { error: "The destination domain must already be a verified domain in your own account." },
      { status: 400 },
    );
  }

  const { db } = loaded;
  const { data: updated, error } = await db
    .from("site_domains")
    .update({ redirect_to_hostname: toHostname, updated_at: new Date().toISOString() })
    .eq("id", domainId)
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Could not set the redirect.", detail: sanitizeApiError(error?.message) },
      { status: 500 },
    );
  }

  invalidateCustomDomainCache(domain.hostname);

  logCreate("domains.redirect_set", { userId: user.id, projectId, domainId, from: domain.hostname, to: toHostname });

  return NextResponse.json({
    domain: updated,
    message:
      domain.status === "verified"
        ? `${domain.hostname} now redirects to ${toHostname}.`
        : `Redirect saved. It takes effect once ${domain.hostname} is verified.`,
  });
}

/** Clear a domain's redirect — it goes back to serving its own project's content. */
export async function DELETE(req: Request, { params }: Params) {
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

  const loaded = await loadDomainForAccess(supabase, user.id, user.email, projectId, domainId);
  if (!loaded) return NextResponse.json({ error: "Domain not found on this website." }, { status: 404 });
  const { db, domain } = loaded;

  const { data: updated, error } = await db
    .from("site_domains")
    .update({ redirect_to_hostname: null, updated_at: new Date().toISOString() })
    .eq("id", domainId)
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (error || !updated) {
    return NextResponse.json(
      { error: "Could not clear the redirect.", detail: sanitizeApiError(error?.message) },
      { status: 500 },
    );
  }

  invalidateCustomDomainCache(domain.hostname);

  logCreate("domains.redirect_cleared", { userId: user.id, projectId, domainId, hostname: domain.hostname });

  return NextResponse.json({ domain: updated, message: `${domain.hostname} serves its own website again.` });
}
