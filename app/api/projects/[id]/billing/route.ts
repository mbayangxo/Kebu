import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { isBillingExemptEmail } from "@/lib/billing/exempt";
import {
  billingDevBypassEnabled,
  getActiveSiteSubscription,
  getLatestSiteSubscription,
  projectHasLiveHosting,
  subscriptionTierId,
} from "@/lib/billing/subscriptions";
import {
  SITE_HOSTING_AUTOPAY_DESCRIPTION,
  SITE_HOSTING_DESCRIPTION,
  KEBU_PLANS,
  KEBU_PRICING_PAGE_ORDER,
  getKebuPlan,
  planLabel,
} from "@/lib/billing/pricing";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { createServiceClient } from "@/lib/opportunity/admin";
import { sanitizeApiError } from "@/lib/sanitize-error";

/**
 * The hosting subscription row is keyed by the project's actual `owner_id` (who pays),
 * never by the caller. An admin collaborator can view/manage billing status, but every
 * lookup/update must use the project's real owner, not the acting admin's own id/email —
 * otherwise collaborator queries would silently miss the owner's real subscription.
 */
async function resolveOwnerEmail(
  ownerId: string,
  actingUserId: string,
  actingUserEmail: string | undefined | null,
): Promise<string | null | undefined> {
  if (ownerId === actingUserId) return actingUserEmail;
  const admin = createServiceClient();
  if (!admin) return null;
  const { data } = await admin.auth.admin.getUserById(ownerId);
  return data.user?.email ?? null;
}

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Billing status for a website project (JOKO monthly hosting). */
export async function GET(_req: Request, { params }: Params) {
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
    select: "id, owner_id, title, status, subdomain",
    action: "billing-get",
    // Billing reveals payment status and controls autopay — a plain editor collaborator
    // should not see or touch this; only an admin seat (or the owner) may.
    minimumRole: "admin",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);
  const ownerId = String(project.owner_id);
  const ownerEmail = await resolveOwnerEmail(ownerId, user.id, user.email);

  const exempt = isBillingExemptEmail(ownerEmail);
  const active = await getActiveSiteSubscription(db, id, ownerId);
  const latest = await getLatestSiteSubscription(db, id, ownerId);
  const canPublish = await projectHasLiveHosting(db, id, ownerId, ownerEmail);
  const tier = subscriptionTierId(active ?? latest);
  const tierPlan = getKebuPlan(tier);

  return NextResponse.json({
    projectId: id,
    provider: "joko",
    heroTier: "shop",
    monthlyUsd: tierPlan.monthlyUsd,
    yearlyUsd: tierPlan.yearlyUsd,
    label: planLabel(tier === "free" ? "shop" : tier),
    description: SITE_HOSTING_DESCRIPTION,
    autopayDescription: SITE_HOSTING_AUTOPAY_DESCRIPTION,
    plans: KEBU_PRICING_PAGE_ORDER.map((pid) => {
      const p = KEBU_PLANS[pid];
      return {
        id: p.id,
        name: p.name,
        monthlyUsd: p.monthlyUsd,
        yearlyUsd: p.yearlyUsd,
        hero: Boolean(p.hero),
        whoFor: p.whoFor,
        tagline: p.tagline,
      };
    }),
    studentPlan: {
      id: KEBU_PLANS.student.id,
      name: KEBU_PLANS.student.name,
      monthlyUsd: KEBU_PLANS.student.monthlyUsd,
      tagline: KEBU_PLANS.student.tagline,
    },
    devBypass: billingDevBypassEnabled(),
    billingExempt: exempt,
    canPublish,
    subscription: active
      ? {
          id: active.id,
          status: active.status,
          tier,
          plan: active.billing_interval ?? active.plan ?? "monthly",
          periodEnd: active.period_end,
          amountUsdCents: active.amount_usd_cents,
          autopayEnabled: Boolean(active.autopay_enabled),
          nextBillingAt: active.next_billing_at ?? active.period_end,
        }
      : latest
        ? {
            id: latest.id,
            status: latest.status,
            tier: subscriptionTierId(latest),
            plan: latest.billing_interval ?? latest.plan ?? "monthly",
            periodEnd: latest.period_end,
            amountUsdCents: latest.amount_usd_cents,
            autopayEnabled: Boolean(latest.autopay_enabled),
            nextBillingAt: latest.next_billing_at,
            pendingCheckoutUrl: latest.pending_checkout_url,
          }
        : null,
  });
}

/** Toggle autopay on the latest/active subscription for this site. */
export async function PATCH(req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const body = (await req.json().catch(() => ({}))) as { autopayEnabled?: boolean };
  if (typeof body.autopayEnabled !== "boolean") {
    return NextResponse.json({ error: "autopayEnabled (true/false) is required." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: id,
    select: "id, owner_id",
    action: "billing-patch",
    minimumRole: "admin",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const project = access.project;
  const db = dbForProjectAccess(supabase, access.via);
  const ownerId = String(project.owner_id);
  const ownerEmail = await resolveOwnerEmail(ownerId, user.id, user.email);

  if (isBillingExemptEmail(ownerEmail)) {
    return NextResponse.json({
      ok: true,
      billingExempt: true,
      autopayEnabled: false,
      message: "Your account does not pay for hosting — autopay is not needed.",
    });
  }

  const latest = await getLatestSiteSubscription(db, id, ownerId);
  if (!latest) {
    return NextResponse.json(
      { error: "Pay for hosting once first, then you can turn on autopay." },
      { status: 400 },
    );
  }

  const now = new Date().toISOString();
  const { error } = await db
    .from("site_subscriptions")
    .update({
      autopay_enabled: body.autopayEnabled,
      autopay_consent_at: body.autopayEnabled ? now : null,
      updated_at: now,
    })
    .eq("id", latest.id)
    .eq("owner_id", ownerId);

  if (error) {
    return NextResponse.json(
      { error: "Could not update autopay. Apply migration 035 if columns are missing.", detail: sanitizeApiError(error.message) },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    autopayEnabled: body.autopayEnabled,
    subscriptionId: latest.id,
  });
}
