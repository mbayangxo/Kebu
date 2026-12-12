import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { shopOrderRateLimit } from "@/lib/api-guard";
import { requireUser, logCreate } from "@/lib/create/auth";
import { createServiceClient } from "@/lib/opportunity/admin";
import { createCartOrder, resolveCartLines } from "@/lib/shop/cart-order";
import { markShopOrderPaid } from "@/lib/shop/joko-order";
import { xofToCauris } from "@/lib/shop/cauris";
import { applyJokoWalletLedger, getJokoWalletBalance } from "@/lib/joko/wallet";
import { assertProjectPlanLimit } from "@/lib/billing/enforce-limits";
import { kebuSitePreviewPath } from "@/lib/create/site-urls";
import { isPublicMarketplaceShop } from "@/lib/shop/marketplace-visibility";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(20).default(1),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().trim().min(8).max(24),
  customerEmail: z.string().trim().email().max(160).optional(),
  buyerCountry: z.string().trim().toUpperCase().length(2).optional(),
});

/**
 * Quick buy with JOKO wallet — skip the site's external checkout and pay
 * instantly from the buyer's own Kebu-held JOKO/Cauris wallet balance.
 * Real balance check + atomic deduction + real ledger entry + real order,
 * reusing the exact same atomic order-creation and payment-completion paths
 * as every other checkout rail (create_shop_cart_atomic, complete_shop_payment).
 * If the balance is insufficient, no order is created and the caller falls
 * back to the shop's normal checkout — the buyer is never blocked.
 */
export async function POST(req: Request) {
  const limited = shopOrderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request.", issues: parsed.error.flatten() }, { status: 400 });
  }

  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });

  const availableProduct = await admin
    .from("project_products")
    .select("id, project_id, is_active")
    .eq("id", parsed.data.productId)
    .eq("is_active", true)
    .eq("is_available", true)
    .maybeSingle();
  const { data: product, error: productError } = availableProduct.error?.code === "42703" && /\bis_available\b/.test(availableProduct.error.message)
    ? await admin.from("project_products").select("id, project_id, is_active").eq("id", parsed.data.productId).eq("is_active", true).maybeSingle()
    : availableProduct;
  if (productError) return NextResponse.json({ error: "Could not verify product availability." }, { status: 503 });
  if (!product) {
    return NextResponse.json({ error: "This product is no longer for sale." }, { status: 404 });
  }

  const { data: project } = await admin
    .from("projects")
    .select("id, owner_id, status, subdomain, site_visibility, site_password_enabled, site_launch_at, seo")
    .eq("id", product.project_id)
    .eq("status", "published")
    .maybeSingle();
  if (!project?.subdomain || !isPublicMarketplaceShop(project)) {
    return NextResponse.json({ error: "This shop is not live." }, { status: 404 });
  }

  const sitePath = kebuSitePreviewPath(project.subdomain);

  const planGate = await assertProjectPlanLimit(admin, project.id, project.owner_id as string, "store");
  if (!planGate.ok) {
    return NextResponse.json({ error: planGate.error, fallback: true, sitePath }, { status: 403 });
  }

  const resolved = await resolveCartLines(admin, project.id as string, [
    { productId: parsed.data.productId, variantId: parsed.data.variantId ?? null, quantity: parsed.data.quantity },
  ]);
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: 400 });
  }
  const amountXof = resolved.lines.reduce((sum, line) => sum + (line.lineAmountXof ?? 0), 0);
  if (!amountXof || resolved.lines.some((l) => l.lineAmountXof == null)) {
    return NextResponse.json(
      { error: "This product has no fixed price to quick-buy. Use the shop's normal checkout.", fallback: true, sitePath },
      { status: 409 },
    );
  }

  const cauris = xofToCauris(amountXof);
  const requiredCauris = cauris.cauris;

  const balance = await getJokoWalletBalance(admin, user.id);
  if (balance < requiredCauris) {
    return NextResponse.json({
      ok: false,
      fallback: true,
      reason: "insufficient_balance",
      requiredCauris,
      balanceCauris: balance,
      sitePath,
      message: `Your JOKO wallet has ${balance.toLocaleString("en-US")} Cauris — this needs ${requiredCauris.toLocaleString("en-US")}. Continue on the shop's normal checkout.`,
    });
  }

  const attemptId = randomUUID();
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([user.id, parsed.data, attemptId]))
    .digest("hex");

  const created = await createCartOrder({
    admin,
    projectId: project.id as string,
    attemptId,
    fingerprint,
    lines: resolved.lines,
    customerName: parsed.data.customerName,
    customerPhone: parsed.data.customerPhone,
    customerNote: "Quick buy — paid instantly from JOKO wallet.",
    customerEmail: parsed.data.customerEmail ?? null,
    paymentPreference: "joko_wallet",
    customerUserId: user.id,
    buyerCountry: parsed.data.buyerCountry ?? null,
    sellerCountry: "SN",
  });
  if (!created.ok) {
    return NextResponse.json({ error: created.error }, { status: created.conflict ? 409 : 503 });
  }

  const reference = `shop_order_${created.orderId.replace(/-/g, "").slice(0, 24)}`;
  await admin
    .from("shop_orders")
    .update({ joko_reference: reference, channel: "joko", updated_at: new Date().toISOString() })
    .eq("id", created.orderId);

  const debit = await applyJokoWalletLedger(admin, {
    ownerId: user.id,
    amountCauris: -requiredCauris,
    reason: "shop_quick_buy",
    orderId: created.orderId,
    idempotencyKey: `quick-buy:${created.orderId}`,
  });

  if (!debit.ok || !debit.result.applied) {
    // Balance changed between the read above and the lock (race) — release the
    // reservation and let the buyer fall back to normal checkout. Never leaves
    // a charged buyer with an unpaid order, and never leaves stock held for a
    // quick-buy that didn't actually pay.
    await admin.rpc("cancel_shop_order_atomic", { p_order_id: created.orderId, p_project_id: project.id });
    const currentBalance = debit.ok ? debit.result.balanceCauris : await getJokoWalletBalance(admin, user.id);
    return NextResponse.json({
      ok: false,
      fallback: true,
      reason: "insufficient_balance",
      requiredCauris,
      balanceCauris: currentBalance,
      sitePath,
      message: "Your JOKO balance changed before this could complete. Continue on the shop's normal checkout.",
    });
  }

  const paid = await markShopOrderPaid(admin, reference, null);
  if (!paid.ok) {
    // The money has already left the buyer's wallet and been recorded — do not
    // double-refund here; this now needs a human to reconcile, same as any other
    // payment-completion failure after a successful charge.
    logCreate("shop.quick_buy_payment_completion_failed", {
      userId: user.id,
      projectId: project.id,
      orderId: created.orderId,
      reference,
      message: paid.error,
    });
    return NextResponse.json(
      { error: "Payment was taken but the order could not be marked paid. Contact Kebu support with this reference.", reference },
      { status: 500 },
    );
  }

  logCreate("shop.quick_buy", { userId: user.id, projectId: project.id, orderId: created.orderId, amountXof, requiredCauris });

  return NextResponse.json({
    ok: true,
    orderId: created.orderId,
    orderNumber: created.orderNumber,
    amountXof,
    paidCauris: requiredCauris,
    balanceCauris: debit.result.balanceCauris,
    redirectPath: `/sites/order-thanks?order=${created.orderId}`,
  });
}
