import { NextResponse } from "next/server";
import { requireUser, logCreate } from "@/lib/create/auth";
import { buildCommerceAnalytics, type CommerceOrderInput } from "@/lib/shop/commerce-insights";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Owner / team shop analytics — patterns from real orders, cart drafts, and site pageviews.
 * Never returns hard-coded “demo” metrics.
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  if (!projectId || !/^[0-9a-f-]{36}$/i.test(projectId)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "shop-analytics",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const { project, db } = access;

  const url = new URL(req.url);
  const rangeDays = Math.min(365, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30));
  const since = new Date(Date.now() - rangeDays * 24 * 60 * 60 * 1000).toISOString();

  const { data: orderRows, error: orderErr } = await db
    .from("shop_orders")
    .select(
      "id, product_name, quantity, payment_status, payment_preference, status, amount_xof, customer_phone, customer_email, customer_user_id, discount_code, channel, sales_segment, created_at, updated_at",
    )
    .eq("project_id", projectId)
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(2000);

  if (orderErr) {
    return NextResponse.json(
      {
        error: orderErr.message?.includes("does not exist")
          ? "Shop orders missing. Apply APPLY_SHOP_ORDERS.sql."
          : "Could not load orders for analytics.",
        detail: sanitizeApiError(orderErr.message),
      },
      { status: 500 },
    );
  }

  // Authoritative refund amounts, from the same webhook/RPC-written ledger
  // complete_shop_payment uses — never guessed, never from a client beacon.
  // Scoped by order id (not by the ledger event's own created_at) so a refund
  // posted after the order's creation window still counts against that order.
  const orderIds = (orderRows ?? []).map((o) => o.id);
  const refundedByOrder = new Map<string, number>();
  if (orderIds.length > 0) {
    const { data: refundRows, error: refundErr } = await db
      .from("shop_payment_ledger_events")
      .select("order_id, amount_xof")
      .eq("project_id", projectId)
      .eq("event_type", "refunded")
      .in("order_id", orderIds);
    if (!refundErr) {
      for (const row of refundRows ?? []) {
        const oid = row.order_id as string | null;
        if (!oid) continue;
        refundedByOrder.set(oid, (refundedByOrder.get(oid) ?? 0) + (Number(row.amount_xof) || 0));
      }
    }
  }

  let drafts: {
    id: string;
    status: string;
    last_seen_at: string;
    customer_email: string | null;
    customer_phone: string | null;
  }[] = [];

  const { data: draftRows, error: draftErr } = await db
    .from("shop_cart_drafts")
    .select("id, status, last_seen_at, customer_email, customer_phone")
    .eq("project_id", projectId)
    .gte("updated_at", since)
    .limit(1000);

  if (!draftErr && draftRows) {
    drafts = draftRows;
  }

  const { data: openDrafts } = await db
    .from("shop_cart_drafts")
    .select("id, status, last_seen_at, customer_email, customer_phone")
    .eq("project_id", projectId)
    .eq("status", "open")
    .limit(200);

  if (openDrafts?.length) {
    const seen = new Set(drafts.map((d) => d.id));
    for (const d of openDrafts) {
      if (!seen.has(d.id)) drafts.push(d);
    }
  }

  let pageviews: number | null = null;
  const { count, error: pvErr } = await db
    .from("site_analytics_events")
    .select("id", { count: "exact", head: true })
    .eq("project_id", projectId)
    .eq("event_type", "pageview")
    .gte("created_at", since);

  if (!pvErr && typeof count === "number") {
    pageviews = count;
  }

  async function countEvents(type: string): Promise<number> {
    const { count: c, error } = await db
      .from("site_analytics_events")
      .select("id", { count: "exact", head: true })
      .eq("project_id", projectId)
      .eq("event_type", type)
      .gte("created_at", since);
    return !error && typeof c === "number" ? c : 0;
  }

  // "order_submitted" (formerly, wrongly, "purchase") is a browser beacon —
  // directional intent only. It is never passed as a payment signal; the
  // authoritative paid/refunded/failed counts below come only from
  // shop_orders.payment_status + the ledger. Both the current and legacy event
  // names are counted so a rollover window (old client bundle still cached in
  // a browser) does not silently undercount the behavioral funnel.
  const [productViews, addToCart, checkoutStart, orderSubmittedCurrent, orderSubmittedLegacy] = await Promise.all([
    countEvents("product_view"),
    countEvents("add_to_cart"),
    countEvents("checkout_start"),
    countEvents("order_submitted"),
    countEvents("purchase"),
  ]);
  const ordersCreatedClientSide = orderSubmittedCurrent + orderSubmittedLegacy;

  const visitorBuckets = {
    countries: {} as Record<string, number>,
    referrers: {} as Record<string, number>,
    devices: {} as Record<string, number>,
  };

  const { data: pvRows } = await db
    .from("site_analytics_events")
    .select("device, meta")
    .eq("project_id", projectId)
    .eq("event_type", "pageview")
    .gte("created_at", since)
    .limit(2000);

  for (const row of pvRows ?? []) {
    const device = typeof row.device === "string" && row.device ? row.device : "unknown";
    visitorBuckets.devices[device] = (visitorBuckets.devices[device] ?? 0) + 1;
    const meta =
      row.meta && typeof row.meta === "object" && !Array.isArray(row.meta)
        ? (row.meta as Record<string, unknown>)
        : {};
    const country = String(meta.country ?? meta.cfCountry ?? "").trim().toUpperCase() || "unknown";
    visitorBuckets.countries[country] = (visitorBuckets.countries[country] ?? 0) + 1;
    const refRaw = String(meta.referrer ?? meta.ref ?? "").trim();
    let referrer = "direct";
    if (refRaw) {
      try {
        referrer = new URL(refRaw).hostname.replace(/^www\./, "") || refRaw.slice(0, 60);
      } catch {
        referrer = refRaw.slice(0, 60);
      }
    }
    visitorBuckets.referrers[referrer] = (visitorBuckets.referrers[referrer] ?? 0) + 1;
  }

  const ordersWithLedger: CommerceOrderInput[] = (orderRows ?? []).map((o) => ({
    ...(o as CommerceOrderInput),
    refunded_xof: refundedByOrder.get(o.id) ?? 0,
  }));

  const summary = buildCommerceAnalytics({
    rangeDays,
    projectId,
    orders: ordersWithLedger,
    drafts,
    pageviews,
    funnel: { productViews, addToCart, checkoutStart, ordersCreatedClientSide },
    visitorBuckets,
  });

  logCreate("shop.analytics_viewed", {
    projectId,
    rangeDays,
    orders: summary.orders.total,
    insights: summary.insights.length,
    via: access.via,
  });

  return NextResponse.json({
    project: {
      id: project.id,
      title: project.title,
      subdomain: project.subdomain,
    },
    summary,
  });
}
