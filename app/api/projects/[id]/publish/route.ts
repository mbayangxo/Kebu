import { builderOperationsEnabled } from "@/lib/create/kcd-render-flag";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import {
  ensureFreeHostingEntitlement,
  projectHasLiveHosting,
} from "@/lib/billing/subscriptions";
import { SITE_HOSTING_BILLING_LABEL, SITE_HOSTING_DESCRIPTION } from "@/lib/billing/pricing";
import { goLiveWebsiteProject } from "@/lib/create/go-live";
import { builderRateLimit } from "@/lib/api-guard";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { recalculateAndStoreReadiness } from "@/lib/kebu-id/create-registration";
import { z } from "zod";
import { recordProjectFlow } from "@/lib/platform/flow-events";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { createServiceClient } from "@/lib/opportunity/admin";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const publishSchema = z.object({
  subdomain: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .min(3)
    .max(48)
    .optional(),
});

/** Publish project → live deployment snapshot + public /sites/{subdomain}. */
export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: id,
    select: "id, owner_id, title, subdomain, status, business_id, document_schema_version",
    action: "publish",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);
  const ownerId = String(project.owner_id);
  if (project.document_schema_version === "kcd-1" && !builderOperationsEnabled(id)) {
    return NextResponse.json({ error: "Publishing this draft is not available yet. Your saved draft is unchanged." }, { status: 409 });
  }

  let body: unknown = {};
  try {
    const text = await req.text();
    if (text.trim()) body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = publishSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const subdomain = parsed.data.subdomain || project.subdomain;
  if (!subdomain) {
    return NextResponse.json({ error: "Subdomain required to publish." }, { status: 400 });
  }

  // Hosting is the project's real owner's subscription — never the acting collaborator's.
  let ownerEmail: string | null | undefined = user.email;
  if (ownerId !== user.id) {
    const admin = createServiceClient();
    const { data } = admin ? await admin.auth.admin.getUserById(ownerId) : { data: null };
    ownerEmail = data?.user?.email ?? null;
  }

  const hostingActive = await projectHasLiveHosting(db, id, ownerId, ownerEmail);
  if (!hostingActive) {
    // projectHasLiveHosting already tried Free entitlement. Failure usually means
    // migration 038 (RLS) or 036 (amount >= 0) is missing — not a paywall.
    const freeRetry = await ensureFreeHostingEntitlement(db, id, ownerId);
    if (!freeRetry) {
      return NextResponse.json(
        {
          error:
            "Could not activate Free hosting for publish. Apply FIX_free_publish.sql (or migrations 036 + 038) in Supabase, then try again. Paid plans still use JOKO checkout.",
          billingRequired: false,
          migrationHint: "FIX_free_publish.sql (036_kebu_subscription_tiers.sql + 038_free_hosting_entitlement_rls.sql)",
          subscribeUrl: `/api/projects/${id}/billing/subscribe`,
          monthlyLabel: SITE_HOSTING_BILLING_LABEL,
          description: SITE_HOSTING_DESCRIPTION,
        },
        { status: 503 },
      );
    }
  }

  const published = await goLiveWebsiteProject({
    supabase: db,
    userId: ownerId,
    projectId: id,
    subdomain,
    businessId: project.business_id,
  });

  if (!published.ok) {
    logCreate("website.publish_failed", { userId: user.id, projectId: id, error: published.error });
    const status = published.status ?? (published.error.includes("already published") ? 409 : 500);
    return NextResponse.json({ error: published.error, detail: sanitizeApiError(published.detail) }, { status });
  }

  // app/sites/[subdomain]/page.tsx ISR-caches for 10 minutes regardless of
  // document_schema_version — a legacy publish needs the same cache bust a
  // kcd-1 publish gets, or the live page keeps serving the pre-publish snapshot.
  revalidatePath(`/sites/${subdomain}`, "layout");
  if (project.subdomain && project.subdomain !== subdomain) revalidatePath(`/sites/${project.subdomain}`, "layout");

  if (project.business_id) {
    await recalculateAndStoreReadiness({ supabase: db, businessId: project.business_id });
  }

  logCreate("website.published", { userId: user.id, projectId: id, subdomain });
  await recordProjectFlow({
    eventType: "website.published",
    projectId: id,
    actorUserId: user.id,
    idempotencyKey: `website.published:${id}:${published.liveUrl}`,
    payload: { subdomain, liveUrl: published.liveUrl },
    notification: {
      title: "Site published",
      body: `${project.title} is live.`,
      actionUrl: `/create/${id}`,
    },
  });

  return NextResponse.json({
    deployment: {
      subdomain,
      public_path: published.publicPath,
      status: "live",
    },
    liveUrl: published.liveUrl,
    plannedKebuAfricaUrl: published.plannedKebuAfricaUrl,
    note: "Live at /sites/{subdomain} on the Kebu app host. Connect your own domain in Site & SEO for www.yourbrand.com.",
  });
}
