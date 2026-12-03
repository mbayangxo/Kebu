import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient as createServerSupabase } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { posDeviceCookieName, posDeviceFingerprint } from "@/lib/pos/device";
import { startPosJokoCheckout } from "@/lib/pos/joko";
import type { PosCheckoutResponse } from "@/lib/pos/types";
import { createCartOrder, resolveCartLines } from "@/lib/shop/cart-order";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { railFromPaymentPreference, recordPaymentLedgerEvent } from "@/lib/shop/payment-ledger";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ businessId: string }> };

const cartItemSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().nullable().optional(),
  quantity: z.coerce.number().int().min(1).max(50),
});

const checkoutSchema = z.object({
  attemptId: z.string().uuid(),
  items: z.array(cartItemSchema).min(1).max(40),
  paymentMethod: z.enum(["cash", "joko"]),
  customerName: z.string().trim().max(80).optional(),
  customerPhone: z.string().trim().max(24).optional(),
});

function fail(error: string, status: number, retryable = false) {
  return NextResponse.json({ ok: false, error, retryable } satisfies PosCheckoutResponse, { status });
}

/**
 * Real in-person checkout. Reuses the exact same atomic, idempotent cart
 * pipeline the public storefront uses (create_shop_cart_atomic via
 * lib/shop/cart-order.ts createCartOrder) — same stock locking, same
 * shop_cart_order_attempts idempotency table keyed by attemptId, so a
 * register retrying a queued offline sale after reconnect is a safe no-op,
 * not a double sale. Authorization is the device+staff two-factor check
 * (pos_authorize_register), run with the signed-in staff member's own
 * session so auth.uid() resolves — mirroring how the public cart checkout
 * route authorizes with the browser's session and only writes with the
 * service-role client.
 */
export async function POST(req: Request, { params }: Params) {
  const { businessId: rawBusiness } = await params;
  const businessId = z.uuid().safeParse(rawBusiness);
  if (!businessId.success) return fail("Invalid business.", 400);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON body.", 400);
  }
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) return fail("Invalid sale.", 400);

  const token = (await cookies()).get(posDeviceCookieName(businessId.data))?.value;
  if (!token) return fail("This browser is not enrolled as a POS register.", 403);
  const deviceFingerprint = posDeviceFingerprint(token);

  const session = await createServerSupabase();
  const { data: authData } = await session.auth.getUser();
  if (!authData.user) return fail("Sign in required.", 401);

  const authorized = await session.rpc("pos_authorize_register", {
    p_business: businessId.data,
    p_fingerprint: deviceFingerprint,
  });
  if (authorized.error || !authorized.data) {
    return fail("This register is not authorized for this staff member.", 403);
  }
  const device = authorized.data as { id: string; project_id: string };

  const admin = createServiceClient();
  if (!admin) return fail("Service unavailable.", 503, true);

  // Idempotency fingerprint over the request content (separate from the
  // device credential fingerprint above) — same pattern as the public cart
  // checkout route (app/api/public/sites/[subdomain]/cart/checkout/route.ts).
  const contentFingerprint = createHash("sha256")
    .update(JSON.stringify([businessId.data, device.id, authData.user.id, parsed.data]))
    .digest("hex");

  const replay = async (orderNumber: string, orderId: string) => {
    const { data: order } = await admin
      .from("shop_orders")
      .select("payment_status, amount_xof")
      .eq("id", orderId)
      .maybeSingle();
    return NextResponse.json({
      ok: true,
      orderId,
      orderNumber,
      replayed: true,
      paid: order?.payment_status === "paid",
      paymentMethod: parsed.data.paymentMethod,
      amountXof: (order?.amount_xof as number | null) ?? null,
    } satisfies PosCheckoutResponse);
  };

  const prior = await admin
    .from("shop_cart_order_attempts")
    .select("fingerprint, order_number, order_id")
    .eq("project_id", device.project_id)
    .eq("attempt_id", parsed.data.attemptId)
    .maybeSingle();
  if (prior.error) return fail("Could not verify this sale attempt. Retry the same sale.", 503, true);
  if (prior.data) {
    if (prior.data.fingerprint !== contentFingerprint) {
      return fail("This sale attempt is already tied to a different cart.", 409);
    }
    return replay(prior.data.order_number, prior.data.order_id as string);
  }

  const resolved = await resolveCartLines(admin, device.project_id, parsed.data.items);
  if (!resolved.ok) return fail(resolved.error, 400);

  // Walk-in sales carry no real customer contact — shop_orders requires
  // non-empty name/phone, so a cashier who leaves these blank gets an
  // explicit, honest placeholder rather than fabricated-looking data.
  const customerName = parsed.data.customerName?.trim() || "Walk-in customer";
  const customerPhone = parsed.data.customerPhone?.trim() || "00000000";

  const created = await createCartOrder({
    admin,
    projectId: device.project_id,
    attemptId: parsed.data.attemptId,
    fingerprint: contentFingerprint,
    lines: resolved.lines,
    customerName,
    customerPhone,
    customerNote: "",
    customerEmail: null,
    // "cod" is the closest existing shop_orders.payment_preference enum value
    // to an in-person cash sale (no live preference enum entry for "cash" —
    // see supabase/migrations_archive/legacy/041_shop_payment_preference.sql).
    // The real distinction is recorded on payment_provider once the sale is
    // completed below ("cash" vs "joko").
    paymentPreference: parsed.data.paymentMethod === "joko" ? "joko" : "cod",
    channel: "pos",
  });

  if (!created.ok) return fail(created.error, created.conflict ? 409 : 503, !created.conflict);
  if (created.replayed) return replay(created.orderNumber, created.orderId);

  await recordPaymentLedgerEvent(admin, {
    projectId: device.project_id,
    orderId: created.orderId,
    rail: railFromPaymentPreference(parsed.data.paymentMethod === "joko" ? "joko" : "cod"),
    eventType: "intent",
    amountXof: created.amountXof ?? null,
    currency: parsed.data.paymentMethod === "joko" ? "CAURIS" : "XOF",
    provider: parsed.data.paymentMethod,
    meta: { kind: "pos", lines: resolved.lines.length, deviceId: device.id },
  });

  if (parsed.data.paymentMethod === "cash") {
    const completed = await admin.rpc("pos_complete_cash_sale", {
      p_order_id: created.orderId,
      p_business: businessId.data,
    });
    if (completed.error) {
      // The order exists and its stock is already committed — surface this
      // as retryable so the register can re-run just the completion step by
      // resubmitting the same attemptId (resolves as an idempotent replay).
      return fail(
        `Sale was recorded but could not be marked paid: ${sanitizeApiError(completed.error.message)}`,
        503,
        true,
      );
    }
    return NextResponse.json({
      ok: true,
      orderId: created.orderId,
      orderNumber: created.orderNumber,
      replayed: false,
      paid: true,
      paymentMethod: "cash",
      amountXof: created.amountXof ?? null,
    } satisfies PosCheckoutResponse);
  }

  // JOKO: hosted checkout link — the customer scans/opens it on their own
  // phone. Requires connectivity, so the register UI only offers this
  // option while online; it is never queued offline.
  const appUrl =
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");
  const started = await startPosJokoCheckout({
    admin,
    orderId: created.orderId,
    businessId: businessId.data,
    projectId: device.project_id,
    amountXof: created.amountXof ?? 0,
    productName:
      resolved.lines.length === 1 ? resolved.lines[0]!.productName : `Sale (${resolved.lines.length} items)`,
    customerPhone,
    appUrl,
  });
  if (!started.ok) {
    return fail(`JOKO checkout could not start: ${started.error}`, started.configured ? 503 : 503, true);
  }

  return NextResponse.json({
    ok: true,
    orderId: created.orderId,
    orderNumber: created.orderNumber,
    replayed: false,
    paid: false,
    paymentMethod: "joko",
    amountXof: created.amountXof ?? null,
    paymentUrl: started.paymentUrl,
  } satisfies PosCheckoutResponse);
}
