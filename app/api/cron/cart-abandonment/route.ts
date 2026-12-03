import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { requireCronSecret } from "@/lib/api-guard";
import { recordPlatformCronRun } from "@/lib/platform/cron-runs";
import { enrollInFlows } from "@/lib/email/automation-flows";
import { mergeSiteCommerce } from "@/lib/create/site-commerce";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Cron — daily (Vercel Hobby plan allows at most once/day; see vercel.json).
 * Finds open carts idle for ≥2 hours with a customer email and not yet enrolled in any
 * cart_abandoned flow. Batch-looks up business_id per project, enrolls each cart in
 * matching active flows, then marks flow_enrolled_at so they are never re-enrolled.
 *
 * Per-shop opt-out: a project whose seo.commerce.cartRecoveryMode is "manual" is skipped
 * entirely here — its owner reviews and sends recovery themselves from Orders → Abandoned
 * carts (ShopAbandonedCartsPanel / PATCH /api/projects/[id]/cart-drafts). Carts are counted
 * as "skipped", never silently enrolled against the owner's choice.
 */
export async function GET(req: NextRequest) {
  const denied = requireCronSecret(req);
  if (denied) return denied;

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  }

  const supabase = createClient(supabaseUrl, serviceKey);
  const startedAt = new Date();
  let enrolled = 0;
  let skipped = 0;
  let errorMessage: string | undefined;

  try {
    const cutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();

    // Fetch enrollable carts (open, has email, not yet enrolled, idle ≥2h)
    const { data: carts, error: cartsErr } = await supabase
      .from("shop_cart_drafts")
      .select("id, project_id, customer_email, customer_name, items")
      .eq("status", "open")
      .not("customer_email", "is", null)
      .is("flow_enrolled_at", null)
      .lt("last_seen_at", cutoff)
      .limit(100);

    if (cartsErr) {
      throw new Error(sanitizeApiError(cartsErr.message));
    }

    if (!carts || carts.length === 0) {
      await recordPlatformCronRun(supabase, {
        jobName: "cart-abandonment",
        status: "ok",
        startedAt,
        summary: { enrolled: 0, skipped: 0 },
      });
      return NextResponse.json({ ok: true, enrolled: 0, skipped: 0 });
    }

    // Batch-lookup business_id + recovery-mode setting for each unique project_id
    const projectIds = [...new Set(carts.map((c) => c.project_id as string).filter(Boolean))];
    const { data: projects } = await supabase
      .from("projects")
      .select("id, business_id, seo")
      .in("id", projectIds);

    const businessByProject = new Map<string, string>();
    const manualProjectIds = new Set<string>();
    for (const p of projects ?? []) {
      if (p.business_id) businessByProject.set(p.id as string, p.business_id as string);
      const commerce = mergeSiteCommerce((p.seo as { commerce?: unknown } | null)?.commerce);
      if (commerce.cartRecoveryMode === "manual") manualProjectIds.add(p.id as string);
    }

    const enrolledIds: string[] = [];

    for (const cart of carts) {
      const projectId = cart.project_id as string;
      if (manualProjectIds.has(projectId)) {
        // Owner chose manual recovery — never auto-enroll. Still visible in
        // Orders → Abandoned carts for the owner to send themselves.
        skipped++;
        continue;
      }
      const businessId = businessByProject.get(projectId);
      if (!businessId || !cart.customer_email) {
        skipped++;
        continue;
      }

      const itemCount = Array.isArray(cart.items)
        ? (cart.items as { quantity?: number }[]).reduce(
            (s, it) => s + (typeof it?.quantity === "number" ? it.quantity : 1),
            0,
          )
        : 0;

      await enrollInFlows(supabase, {
        businessId,
        trigger: "cart_abandoned",
        email: cart.customer_email as string,
        context: {
          subscriberName: (cart.customer_name as string | null) ?? undefined,
          cartTotal: `${itemCount} article${itemCount !== 1 ? "s" : ""}`,
        },
      });

      enrolledIds.push(cart.id as string);
      enrolled++;
    }

    // Mark all enrolled carts so they are never re-processed
    if (enrolledIds.length > 0) {
      await supabase
        .from("shop_cart_drafts")
        .update({ flow_enrolled_at: new Date().toISOString() })
        .in("id", enrolledIds);
    }

    await recordPlatformCronRun(supabase, {
      jobName: "cart-abandonment",
      status: "ok",
      startedAt,
      summary: { enrolled, skipped },
    });
  } catch (err) {
    errorMessage = sanitizeApiError(
      err instanceof Error ? err.message : String(err),
      "Cart abandonment cron failed.",
    );
    const supabase2 = createClient(supabaseUrl, serviceKey);
    await recordPlatformCronRun(supabase2, {
      jobName: "cart-abandonment",
      status: "error" as const,
      startedAt,
      errorMessage,
      summary: { enrolled, skipped },
    });
    return NextResponse.json({ ok: false, error: errorMessage }, { status: 500 });
  }

  return NextResponse.json({ ok: true, enrolled, skipped });
}
