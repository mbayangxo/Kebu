import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { shopOrderRateLimit } from "@/lib/api-guard";
import { requireUser, logCreate } from "@/lib/create/auth";
import { createServiceClient } from "@/lib/opportunity/admin";
import { createCartOrder, resolveCartLines } from "@/lib/shop/cart-order";
import { xofToCauris } from "@/lib/shop/cauris";
import { getJokoWalletBalance } from "@/lib/joko/wallet";
import { assertProjectPlanLimit } from "@/lib/billing/enforce-limits";
import { kebuSitePreviewPath } from "@/lib/create/site-urls";
import { isPublicMarketplaceShop } from "@/lib/shop/marketplace-visibility";
import { deliveryAddressSchema, deliveryAddressForStorage } from "@/lib/shop/delivery-address";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  attemptId: z.string().uuid(),
  productId: z.string().uuid(),
  variantId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(20).default(1),
  customerName: z.string().trim().min(1).max(80),
  customerPhone: z.string().trim().min(8).max(24),
  customerEmail: z.string().trim().email().max(160).optional(),
  buyerCountry: z.string().trim().toUpperCase().length(2).optional(),
  deliveryAddress: deliveryAddressSchema.optional(),
});

/**
 * Quick buy with JOKKO wallet — skip the site's external checkout and pay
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

  const { attemptId } = parsed.data;
  const fingerprint = createHash("sha256").update(JSON.stringify([user.id, parsed.data])).digest("hex");
  // A retry must find the receipt even when the first request bought the last item.
  const receipt = await admin.rpc("shop_wallet_receipt", {
    p_attempt:attemptId, p_buyer:user.id, p_fingerprint:fingerprint,
  });
  if (receipt.error) return NextResponse.json({error:"Cannot check your payment. Retry the same purchase."},{status:503});
  if (receipt.data) {
    const r = receipt.data;
    return NextResponse.json({ok:true, replayed:true, orderId:r.id, orderNumber:r.order_number,
      amountXof:r.amount_xof, paidCauris:r.paid_cauris, balanceCauris:r.balance_cauris,
      redirectPath:`/sites/order-thanks?order=${r.id}`});
  }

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

  if (requiredCauris <= 0) return NextResponse.json({error:"Price cannot be represented in Cauris."},{status:409});

  const created = await createCartOrder({
    admin,
    projectId: project.id as string,
    attemptId,
    fingerprint,
    lines: resolved.lines,
    customerName: parsed.data.customerName,
    customerPhone: parsed.data.customerPhone,
    customerNote: "Quick buy — paid instantly from JOKKO wallet.",
    customerEmail: parsed.data.customerEmail ?? null,
    paymentPreference: "joko",
    channel: "web",
    walletCauris: requiredCauris,
    customerUserId: user.id,
    buyerCountry: parsed.data.buyerCountry ?? null,
    sellerCountry: "SN",
    deliveryAddress: parsed.data.deliveryAddress ? deliveryAddressForStorage(parsed.data.deliveryAddress) : null,
  });
  if (!created.ok) {
    if (created.insufficient) return NextResponse.json({
      ok:false, fallback:true, reason:"insufficient_balance", requiredCauris,
      balanceCauris:await getJokoWalletBalance(admin,user.id), sitePath, message:created.error,
    });
    if (created.validation) {
      return NextResponse.json({ error: created.error, fallback: true, sitePath }, { status: 400 });
    }
    return NextResponse.json({ error: created.error }, { status: created.conflict ? 409 : 503 });
  }
  if (!created.wallet) return NextResponse.json({error:"Missing receipt. Retry the same purchase."},{status:503});

  logCreate("shop.quick_buy", { userId: user.id, projectId: project.id, orderId: created.orderId, amountXof, requiredCauris });

  return NextResponse.json({
    ok: true,
    orderId: created.orderId,
    orderNumber: created.orderNumber,
    amountXof,
    paidCauris: created.wallet.paid,
    balanceCauris: created.wallet.balance,
    redirectPath: `/sites/order-thanks?order=${created.orderId}`,
  });
}
