import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser, logCreate } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import {
  fulfillShopOrder,
  SHOP_ORDER_FULFILL_STATUSES,
  type FulfillNotifyVia,
  type ShopFulfillStatus,
} from "@/lib/shop/fulfillment";
import { updateDeliveryProgress } from "@/lib/shop/update-delivery-progress";
import { updatePrepProgress } from "@/lib/shop/update-prep-progress";
import { SHOP_CARRIERS } from "@/lib/shop/carriers";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Merchant order list for an owned or team shop. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "shop-orders",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = access.db;

  const selectOrders = (delivery: boolean, digitalOrdering: boolean, address: boolean) => db
    .from("shop_orders")
    .select(
      "id, order_number, product_id, product_name, product_upc, product_sku, price_label, quantity, customer_name, customer_phone, customer_email, customer_note, payment_preference, payment_status, amount_xof, status, channel, sales_segment, tracking_number, carrier, tracking_url, fulfilled_at, archived_at, customer_notified_at, customer_notify_via, is_gift, recipient_name, recipient_phone, recipient_email, gift_message, gift_public_id, created_at, updated_at"
        + (delivery ? ", delivery_status, delivery_updated_at" : "")
        + (digitalOrdering ? ", order_type, table_number, prep_status, prep_updated_at" : "")
        + (address
          ? ", delivery_recipient_name, delivery_phone, delivery_country_code, delivery_city, delivery_address_line, delivery_landmark, delivery_instructions"
          : ""),
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(150);

  let withAddress = await selectOrders(true, true, true);
  const deliveryAddressAvailable = !withAddress.error;
  if (withAddress.error && /delivery_recipient_name|delivery_phone|delivery_country_code|delivery_city|delivery_address_line|delivery_landmark|delivery_instructions/i.test(withAddress.error.message)) {
    withAddress = await selectOrders(true, true, false);
  }
  let withFulfill = withAddress;
  let digitalOrderingAvailable = !withFulfill.error;
  if (withFulfill.error && /order_type|table_number|prep_status|prep_updated_at/i.test(withFulfill.error.message)) {
    digitalOrderingAvailable = false;
    withFulfill = await selectOrders(true, false, false);
  }
  const deliveryTrackingAvailable = !withFulfill.error;
  if (withFulfill.error && /delivery_status|delivery_updated_at/i.test(withFulfill.error.message)) {
    withFulfill = await selectOrders(false, false, false);
  }
  let rows: Record<string, unknown>[] | null = withFulfill.data as Record<string, unknown>[] | null;
  let loadError = withFulfill.error;

  if (loadError && /tracking_number|carrier|archived_at|customer_email/i.test(loadError.message)) {
    const mid = await db
      .from("shop_orders")
      .select(
        "id, order_number, product_id, product_name, product_upc, product_sku, price_label, quantity, customer_name, customer_phone, customer_note, payment_preference, payment_status, amount_xof, status, channel, created_at, updated_at",
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(150);
    rows = (mid.data ?? []).map((row) => ({
      ...row,
      customer_email: null,
      tracking_number: null,
      carrier: null,
      tracking_url: null,
      fulfilled_at: null,
      archived_at: null,
      customer_notified_at: null,
      customer_notify_via: null,
    }));
    loadError = mid.error;
  }

  if (loadError && /order_number|product_upc|product_sku/i.test(loadError.message)) {
    const midCodes = await db
      .from("shop_orders")
      .select(
        "id, product_id, product_name, price_label, quantity, customer_name, customer_phone, customer_note, payment_preference, payment_status, amount_xof, status, channel, created_at, updated_at",
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(150);
    if (!midCodes.error) {
      rows = (midCodes.data ?? []).map((row) => ({
        ...row,
        order_number: null,
        product_upc: null,
        product_sku: null,
        customer_email: null,
        tracking_number: null,
        carrier: null,
        tracking_url: null,
        fulfilled_at: null,
        archived_at: null,
        customer_notified_at: null,
        customer_notify_via: null,
      }));
      loadError = null;
    } else {
      loadError = midCodes.error;
    }
  }

  if (loadError && /payment_status|amount_xof/i.test(loadError.message)) {
    const mid = await db
      .from("shop_orders")
      .select(
        "id, product_id, product_name, price_label, quantity, customer_name, customer_phone, customer_note, payment_preference, status, channel, created_at, updated_at",
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(150);
    if (!mid.error) {
      rows = (mid.data ?? []).map((row) => ({
        ...row,
        payment_status: "unpaid",
        amount_xof: null,
        order_number: null,
        product_upc: null,
        product_sku: null,
        customer_email: null,
        tracking_number: null,
        carrier: null,
        tracking_url: null,
        fulfilled_at: null,
        archived_at: null,
        customer_notified_at: null,
        customer_notify_via: null,
      }));
      loadError = null;
    } else {
      loadError = mid.error;
    }
  }

  if (loadError && /payment_preference/i.test(loadError.message)) {
    const fallback = await db
      .from("shop_orders")
      .select(
        "id, product_id, product_name, price_label, quantity, customer_name, customer_phone, customer_note, status, channel, created_at, updated_at",
      )
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })
      .limit(150);
    if (fallback.error) {
      return NextResponse.json(
        {
          error: fallback.error.message?.includes("does not exist")
            ? "Orders table missing. Apply APPLY_SHOP_ORDERS.sql in Supabase."
            : "Could not load orders.",
          detail: sanitizeApiError(fallback.error.message),
        },
        { status: 500 },
      );
    }
    return NextResponse.json({
      orders: fallback.data ?? [],
      carriers: SHOP_CARRIERS,
      deliveryTrackingAvailable: false,
      digitalOrderingAvailable: false,
    });
  }

  if (loadError) {
    return NextResponse.json(
      {
        error: loadError.message?.includes("does not exist")
          ? "Orders table missing. Apply APPLY_SHOP_ORDERS.sql in Supabase."
          : "Could not load orders.",
        detail: sanitizeApiError(loadError.message),
      },
      { status: 500 },
    );
  }

  const orders = rows ?? [];
  const orderIds = orders.map((o) => o.id as string);
  const itemsByOrder: Record<
    string,
    {
      product_name: string;
      product_upc: string | null;
      product_sku: string | null;
      price_label: string;
      quantity: number;
      sort_order: number;
    }[]
  > = {};

  if (orderIds.length) {
    const itemsRes = await db
      .from("shop_order_items")
      .select(
        "order_id, product_name, product_upc, product_sku, price_label, quantity, sort_order",
      )
      .in("order_id", orderIds)
      .order("sort_order", { ascending: true });
    if (!itemsRes.error && itemsRes.data) {
      for (const row of itemsRes.data) {
        const oid = row.order_id as string;
        if (!itemsByOrder[oid]) itemsByOrder[oid] = [];
        itemsByOrder[oid]!.push({
          product_name: row.product_name,
          product_upc: row.product_upc ?? null,
          product_sku: row.product_sku ?? null,
          price_label: row.price_label ?? "",
          quantity: row.quantity,
          sort_order: row.sort_order ?? 0,
        });
      }
    }
  }

  // Delivery address snapshots (20261218010000_shop_delivery_addresses.sql).
  // Separate read so a database without the column still lists orders.
  const addressByOrder: Record<string, unknown> = {};
  if (orderIds.length) {
    const addr = await db.from("shop_orders").select("id, delivery_address").in("id", orderIds).not("delivery_address", "is", null);
    if (!addr.error) for (const row of addr.data ?? []) addressByOrder[row.id as string] = row.delivery_address;
  }

  return NextResponse.json({
    orders: orders.map((o) => ({
      ...o,
      items: itemsByOrder[o.id as string] ?? [],
      delivery_address: addressByOrder[o.id as string] ?? null,
    })),
    carriers: SHOP_CARRIERS,
    deliveryTrackingAvailable,
    digitalOrderingAvailable,
    deliveryAddressAvailable,
  });
}

/**
 * Update order: status · fulfill (tracking + carrier + notify) · archive · email customer.
 */
export async function PATCH(req: Request, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;
  if (req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    return NextResponse.json({ error: "JSON body required." }, { status: 415 });
  }
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rec = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const orderId = typeof rec.orderId === "string" ? rec.orderId : "";
  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return NextResponse.json({ error: "Invalid order id." }, { status: 400 });
  }

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id, title, subdomain, business_id",
    action: "shop-orders-patch",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = access.db;
  const project = access.project;

  if (rec.action === "sales_segment") {
    if (rec.segment !== "b2b" && rec.segment !== "b2c" && rec.segment !== null) {
      return NextResponse.json({ error: "Choose B2B, B2C, or Unclassified." }, { status: 400 });
    }
    const { data, error } = await db.from("shop_orders").update({ sales_segment: rec.segment })
      .eq("id", orderId).eq("project_id", projectId).select("id").maybeSingle();
    if (error) return NextResponse.json({ error: "Could not classify the order." }, { status: 503 });
    if (!data) return NextResponse.json({ error: "Order not found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  }

  if (rec.action === "delivery") {
    const result = await updateDeliveryProgress(db, {
      projectId, orderId, expected: rec.expectedDeliveryStatus, next: rec.deliveryStatus,
    });
    return NextResponse.json(result, { status: result.status });
  }

  if (rec.action === "prep") {
    const result = await updatePrepProgress(db, {
      projectId, orderId, expected: rec.expectedPrepStatus, next: rec.prepStatus,
    });
    return NextResponse.json(result, { status: result.status });
  }

  const actionRaw = typeof rec.action === "string" ? rec.action : "status";
  const status = typeof rec.status === "string" ? rec.status : "";
  const trackingNumber =
    typeof rec.trackingNumber === "string" ? rec.trackingNumber : null;
  const carrier = typeof rec.carrier === "string" ? rec.carrier : null;
  const notifyVia = (
    typeof rec.notifyVia === "string" ? rec.notifyVia : "whatsapp"
  ) as FulfillNotifyVia;
  const emailCustomer = rec.emailCustomer === true;

  const action =
    actionRaw === "refund"
      ? "refund"
      : actionRaw === "fulfill" || actionRaw === "archive" || actionRaw === "status"
        ? actionRaw
        : status === "archived"
          ? "archive"
          : status === "fulfilled" && (trackingNumber || carrier || emailCustomer)
            ? "fulfill"
            : "status";

  if (action === "refund") {
    return NextResponse.json({
      error: "This action cannot issue a refund. Refund through the payment provider, then contact Kebu support to reconcile the order.",
    }, { status: 409 });
  }

  if (action === "status" && !SHOP_ORDER_FULFILL_STATUSES.includes(status as ShopFulfillStatus)) {
    return NextResponse.json({ error: "Invalid status." }, { status: 400 });
  }

  // Cancellation takes a separate, atomic path: the status transition and stock
  // restoration both happen inside one database function (cancel_shop_order_atomic),
  // holding a row lock across both steps. This is what actually makes concurrent
  // cancel requests for the same order safe -- two requests that each read the
  // order's status via a plain SELECT before either commits (the old failure mode)
  // can no longer both see "not yet cancelled" and both restore stock, because the
  // row lock serializes them: whichever commits first performs the transition and
  // restores stock exactly once, and the other sees status already = 'cancelled'
  // once unblocked and does nothing. See migration 20261106070000.
  if (action === "status" && status === "cancelled") {
    const admin = createServiceClient();
    if (!admin) {
      return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
    }
    const { data, error } = await admin.rpc("cancel_shop_order_atomic", {
      p_order_id: orderId,
      p_project_id: projectId,
    });
    const row = (Array.isArray(data) ? data[0] : data) as
      | { ok: boolean; found: boolean; already_cancelled: boolean; restored: boolean; order_row: Record<string, unknown> | null }
      | undefined;
    if (error || !row?.ok || !row.found || !row.order_row) {
      return NextResponse.json(
        {
          error: error?.message?.includes("cancel_shop_order_atomic")
            ? "Apply migration 20261106070000_cancel_shop_order_atomic.sql."
            : "Order not found.",
        },
        { status: error?.message?.includes("cancel_shop_order_atomic") ? 503 : 404 },
      );
    }

    logCreate("shop.order_fulfill", {
      userId: user.id,
      projectId,
      orderId,
      action: "status",
      status: "cancelled",
      emailed: false,
      smsSent: false,
    });

    return NextResponse.json({
      order: row.order_row,
      whatsappHref: null,
      emailed: false,
      smsSent: false,
      carriers: SHOP_CARRIERS,
    });
  }

  const { data: existing } = await db
    .from("shop_orders")
    .select("id, status, product_id, quantity")
    .eq("id", orderId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!existing) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  const admin = createServiceClient();
  const result = await fulfillShopOrder(db, admin, {
    orderId,
    projectId,
    action,
    status: status as ShopFulfillStatus,
    trackingNumber,
    carrier,
    notifyVia: emailCustomer && notifyVia === "none" ? "email" : notifyVia,
    emailCustomer,
    shopName: typeof project.title === "string" ? project.title : "Shop",
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status ?? 500 },
    );
  }

  logCreate("shop.order_fulfill", {
    userId: user.id,
    projectId,
    orderId,
    action,
    status: result.order.status,
    emailed: result.emailed,
    smsSent: result.smsSent,
  });

  return NextResponse.json({
    order: result.order,
    whatsappHref: result.whatsappHref,
    emailed: result.emailed,
    smsSent: result.smsSent,
    carriers: SHOP_CARRIERS,
  });
}
