import { deliveryFieldsSchema, type StoredDeliveryAddress } from "@/lib/shop/delivery-address";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { allocateShopOrderNumber } from "@/lib/shop/codes";
import { applyPercentOff, resolveActiveDiscount } from "@/lib/shop/discounts";
import { resolveAffiliateCodeForAttribution, incrementAffiliateUse } from "@/lib/shop/affiliates";
import {
  giftCardApplyAmount,
  resolveActiveGiftCard,
} from "@/lib/shop/gift-cards";
import { parseXofFromLabel } from "@/lib/shop/cauris";
import { SHOP_PAYMENT_PREFERENCES } from "@/lib/create/site-commerce";
import { quoteShippingCorridor } from "@/lib/shop/shipping-corridors";
import { resolveShippingOptionForOrder } from "@/lib/shop/shipping-options";
import { computeJokoFulfillmentCommissionXof } from "@/lib/shop/joko-fulfillment";
import {
  giftColumnsForInsert,
  giftWhatsAppSuffix,
  shopGiftFieldsSchema,
  type ShopGiftFields,
} from "@/lib/shop/gift-order";
import { orderTypeColumnsForInsert, orderTypeFieldsSchema, type OrderTypeFields } from "@/lib/shop/order-type";
import {
  deliveryAddressColumnsForInsert,
  deliveryAddressRequiredError,
  shopDeliveryAddressSchema,
  type ShopDeliveryAddress,
} from "@/lib/shop/delivery-address";

export const cartLineSchema = z.object({
  productId: z.string().uuid(),
  variantId: z.string().uuid().optional().nullable(),
  quantity: z.coerce.number().int().min(1).max(20).default(1),
});

export const shopCartCheckoutSchema = z
  .object({
    items: z.array(cartLineSchema).min(1).max(24),
    customerName: z.string().trim().min(1).max(80),
    customerPhone: z.string().trim().min(8).max(24),
    customerNote: z.string().trim().max(400).default(""),
    customerEmail: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().trim().email().max(254).optional(),
    ),
    /** Proof from POST …/checkout/email/verify (or skip when signed-in email matches). */
    emailVerificationToken: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
        z.string().trim().min(16).max(128).optional(),
      )
      .optional(),
    paymentPreference: z.enum(SHOP_PAYMENT_PREFERENCES).optional().default("whatsapp"),
    discountCode: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
        z.string().trim().max(32).optional(),
      )
      .optional(),
    affiliateCode: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
        z.string().trim().max(32).optional(),
      )
      .optional(),
    giftCardCode: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
        z.string().trim().max(32).optional(),
      )
      .optional(),
    sessionKey: z.string().trim().min(8).max(80).optional(),
    buyerCountry: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    /** Id only — the real price is always looked up server-side, never trusted from the client. */
    shippingOptionId: z.string().trim().uuid().optional(),
    /** Required server-side only once resolved cart lines contain a physical item. */
    deliveryAddress: shopDeliveryAddressSchema.optional(),
  })
  .and(shopGiftFieldsSchema)
  .and(orderTypeFieldsSchema)
  .and(deliveryFieldsSchema);

export const shopCartCheckoutRequestSchema = shopCartCheckoutSchema.and(z.object({attemptId:z.string().uuid()}));

export type ShopCartCheckoutInput = z.infer<typeof shopCartCheckoutSchema>;

export type ResolvedCartLine = {
  productId: string;
  variantId: string | null;
  variantName: string | null;
  productName: string;
  priceLabel: string;
  priceXof: number | null;
  upc: string | null;
  sku: string | null;
  quantity: number;
  lineAmountXof: number | null;
  /** False/unknown defaults to "needs physical delivery" — the safe default. */
  isDigital: boolean;
};

type CartLineInput = { productId: string; variantId?: string | null; quantity: number };

function cartMergeKey(it: CartLineInput): string {
  return `${it.productId}:${it.variantId ?? ""}`;
}

export async function resolveCartLines(
  admin: SupabaseClient,
  projectId: string,
  items: CartLineInput[],
): Promise<{ ok: true; lines: ResolvedCartLine[] } | { ok: false; error: string }> {
  const merged = new Map<string, CartLineInput>();
  for (const it of items) {
    const k = cartMergeKey(it);
    const prev = merged.get(k);
    merged.set(k, {
      productId: it.productId,
      variantId: it.variantId ?? null,
      quantity: (prev?.quantity ?? 0) + it.quantity,
    });
  }
  const linesIn = [...merged.values()];
  if (!linesIn.length) return { ok: false, error: "Cart is empty." };
  if (linesIn.some(item => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20)) {
    return { ok: false, error: "Choose between 1 and 20 of each product or variant." };
  }

  const ids = [...new Set(linesIn.map((l) => l.productId))];
  let { data: products, error } = await admin
    .from("project_products")
    .select("id, name, price_label, price_xof, upc, sku, is_active, has_variants, is_digital")
    .eq("project_id", projectId)
    .eq("is_active", true)
    .in("id", ids);

  if (error && /upc|sku|price_xof|has_variants|is_digital/i.test(error.message ?? "")) {
    const fallback = await admin
      .from("project_products")
      .select("id, name, price_label, is_active")
      .eq("project_id", projectId)
      .eq("is_active", true)
      .in("id", ids);
    products = (fallback.data ?? []).map((p) => ({
      ...p,
      price_xof: null,
      upc: null,
      sku: null,
      has_variants: false,
      // Column may be missing on an unmigrated DB — default to "physical"
      // (the safe default: never silently skip a real delivery-address
      // requirement because a column could not be read).
      is_digital: false,
    }));
    error = fallback.error;
  }

  if (error) return { ok: false, error: "Could not load cart products." };
  if (!products?.length) return { ok: false, error: "No products in cart are for sale." };

  const variantIds = linesIn.map((l) => l.variantId).filter((v): v is string => Boolean(v));
  let variants: {
    id: string;
    product_id: string;
    name: string;
    option1: string;
    option2: string;
    option3: string;
    price_label: string;
    price_xof: number | null;
    sku: string | null;
    is_active: boolean;
  }[] = [];
  if (variantIds.length) {
    const { data: variantRows } = await admin
      .from("project_product_variants")
      .select("id, product_id, name, option1, option2, option3, price_label, price_xof, sku, is_active")
      .eq("project_id", projectId)
      .in("id", variantIds)
      .eq("is_active", true);
    variants = variantRows ?? [];
  }
  const byVariant = new Map(variants.map((v) => [v.id, v]));

  const byId = new Map(products.map((p) => [p.id, p]));
  const lines: ResolvedCartLine[] = [];
  for (const item of linesIn) {
    const p = byId.get(item.productId);
    if (!p) return { ok: false, error: "A product in your cart is no longer for sale." };
    const hasVariants = Boolean((p as { has_variants?: boolean }).has_variants);
    if (hasVariants && !item.variantId) {
      return { ok: false, error: `Choose a variant for ${p.name}.` };
    }
    const variant = item.variantId ? byVariant.get(item.variantId) : null;
    if (item.variantId && (!variant || variant.product_id !== p.id)) {
      return { ok: false, error: "A variant in your cart is no longer available." };
    }
    const variantName = variant
      ? [variant.option1, variant.option2, variant.option3].filter(Boolean).join(" / ") || variant.name
      : null;
    const priceLabel = variant?.price_label || p.price_label || "";
    const unitXof =
      typeof variant?.price_xof === "number"
        ? variant.price_xof
        : typeof p.price_xof === "number"
          ? p.price_xof
          : parseXofFromLabel(priceLabel || p.price_label);
    const qty = item.quantity;
    const displayName = variantName ? `${p.name} (${variantName})` : p.name;
    lines.push({
      productId: p.id,
      variantId: variant?.id ?? null,
      variantName,
      productName: displayName,
      priceLabel,
      priceXof: unitXof,
      upc: typeof p.upc === "string" ? p.upc : null,
      sku: typeof variant?.sku === "string" ? variant.sku : typeof p.sku === "string" ? p.sku : null,
      quantity: qty,
      lineAmountXof: unitXof != null ? unitXof * qty : null,
      isDigital: (p as { is_digital?: boolean | null }).is_digital === true,
    });
  }
  return { ok: true, lines };
}

export function cartWhatsAppMessage(opts: {
  orderNumber: string;
  lines: ResolvedCartLine[];
  customerName: string;
  customerNote: string;
  paymentPreference?: string;
  discountCode?: string | null;
  discountPercent?: number | null;
  giftCardCode?: string | null;
  giftCardAmountXof?: number | null;
  isGift?: boolean;
  recipientName?: string;
  recipientPhone?: string;
  giftMessage?: string;
}): string {
  const lines = opts.lines
    .map((l) => {
      const price = l.priceLabel ? ` (${l.priceLabel})` : "";
      const upc = l.upc ? ` UPC ${l.upc}` : "";
      return `${l.quantity}× ${l.productName}${price}${upc}`;
    })
    .join("\n");
  const note = opts.customerNote.trim() ? `\nNote: ${opts.customerNote.trim()}` : "";
  const pay = opts.paymentPreference ? `\nPay preference: ${opts.paymentPreference}` : "";
  const disc =
    opts.discountCode && opts.discountPercent
      ? `\nDiscount: ${opts.discountCode} (−${opts.discountPercent}%)`
      : "";
  const gc =
    opts.giftCardCode && opts.giftCardAmountXof
      ? `\nGift card ${opts.giftCardCode}: −${opts.giftCardAmountXof} XOF`
      : "";
  const gift = giftWhatsAppSuffix(opts);
  return `Hi — I placed a Kebu shop order ${opts.orderNumber}.\n${lines}\nFrom: ${opts.customerName}${pay}${disc}${gc}${note}${gift}`;
}

export async function createCartOrder(opts: {
  admin: SupabaseClient;
  projectId: string;
  attemptId: string;
  walletCauris?: number;
  fingerprint: string;
  lines: ResolvedCartLine[];
  customerName: string;
  customerPhone: string;
  customerNote: string;
  customerEmail: string | null;
  paymentPreference: string;
  discountCode?: string | null;
  affiliateCode?: string | null;
  giftCardCode?: string | null;
  customerUserId?: string | null;
  gift?: ShopGiftFields;
  /**
   * Digital ordering (pickup/delivery/dine-in). Omitted or orderType unset =
   * no change from today — the order never enters the kitchen/fulfillment
   * queue. NOT supported together with a Joko Fulfillment shippingOptionId
   * (that commission path uses a separate insert function — see
   * create_shop_order_with_fulfillment — which this does not touch); a
   * caller passing both gets the shipping/commission path and this is
   * silently ignored.
   */
  orderType?: OrderTypeFields;
  buyerCountry?: string | null;
  sellerCountry?: string | null;
  shippingOptionId?: string | null;
  /** Snapshot from resolveCheckoutDelivery (lib/shop/checkout-fulfilment.ts); null for digital/pickup/POS. */
  deliveryAddress?: StoredDeliveryAddress | null;
  /** Defaults to "whatsapp" — pass "pos" for an in-person register sale. */
  channel?: string;
}): Promise<
  | {
      ok: true;
      orderId: string;
      replayed: boolean;
      wallet?: { paid: number; balance: number };
      orderNumber: string;
      amountXof: number | null;
      discountPercent: number | null;
      discountCode: string | null;
      giftCardCode: string | null;
      giftCardAmountXof: number | null;
      giftPublicId: string | null;
      shippingAmountXof: number | null;
      shippingLabel: string | null;
    }
  | { ok: false; error: string; insufficient?: boolean; conflict?: boolean; validation?: boolean }
> {
  // A delivery address is required once ANY line in the cart is a physical
  // (non-digital) product — a mixed cart still needs somewhere to ship the
  // physical items. Validated before any lookup below has a side effect.
  // Exceptions: a Kebu POS sale (channel "pos") is an in-person register
  // transaction — the buyer is standing at the counter — and a digital-
  // ordering order_type of "pickup" or "dine_in" (lib/shop/order-type.ts)
  // is, by definition, collected or eaten in person. Only an explicit
  // "delivery" order_type, or no order_type at all (ordinary web/WhatsApp
  // checkout), needs an address.
  const noAddressNeeded =
    opts.channel === "pos" || opts.orderType?.orderType === "pickup" || opts.orderType?.orderType === "dine_in";
  const needsPhysicalDelivery = !noAddressNeeded && opts.lines.some((l) => !l.isDigital);
  // opts.deliveryAddress is the newer structured StoredDeliveryAddress
  // (lib/shop/delivery-address.ts), with street/building instead of a single
  // addressLine — deliveryAddressRequiredError/deliveryAddressColumnsForInsert
  // below still speak the older flat ShopDeliveryAddress shape (city/
  // addressLine/landmark/instructions), so adapt once here rather than carry
  // two parallel delivery-address systems through this whole function.
  const flatDeliveryAddress: ShopDeliveryAddress | null = opts.deliveryAddress
    ? {
        city: opts.deliveryAddress.city,
        addressLine: [opts.deliveryAddress.street, opts.deliveryAddress.building].filter(Boolean).join(", "),
        landmark: opts.deliveryAddress.landmark ?? "",
        instructions: opts.deliveryAddress.instructions ?? "",
      }
    : null;
  const addressError = deliveryAddressRequiredError(needsPhysicalDelivery, flatDeliveryAddress);
  if (addressError) return { ok: false, error: addressError, validation: true };

  const discountResult = await resolveActiveDiscount(
    opts.admin,
    opts.projectId,
    opts.discountCode,
  );
  if (!discountResult.ok) return { ok: false, error: discountResult.error };
  const discount = discountResult.discount;
  const affiliateCode = await resolveAffiliateCodeForAttribution(opts.admin, opts.projectId, opts.affiliateCode);

  const giftCardResult = await resolveActiveGiftCard(
    opts.admin,
    opts.projectId,
    opts.giftCardCode,
  );
  if (!giftCardResult.ok) return { ok: false, error: giftCardResult.error };
  const giftCard = giftCardResult.card;

  const orderNumber = await allocateShopOrderNumber(opts.admin, opts.projectId);
  const primary = opts.lines[0]!;
  let totalXof: number | null = opts.lines.every((l) => l.lineAmountXof != null)
    ? opts.lines.reduce((s, l) => s + (l.lineAmountXof ?? 0), 0)
    : null;
  const beforeDiscount = totalXof;
  if (totalXof != null && discount) {
    totalXof = applyPercentOff(totalXof, discount.percent_off);
  }

  let giftCardAmount = 0;
  if (giftCard && totalXof != null) {
    giftCardAmount = giftCardApplyAmount(giftCard.balance_xof, totalXof);
    totalXof = Math.max(0, totalXof - giftCardAmount);
  } else if (giftCard && totalXof == null) {
    return {
      ok: false,
      error: "Gift cards need XOF prices on products. Add prices in Shop, then try again.",
    };
  }

  const gift = opts.gift ?? { isGift: false, recipientName: "", recipientPhone: "", giftMessage: "" };
  const giftCols = giftColumnsForInsert(gift);
  const sellerCountry = (opts.sellerCountry ?? "SN").toUpperCase();

  // Real, seller-defined shipping choice takes priority — looked up fresh by
  // id, scoped to this project, so the client's chosen label/price never
  // reaches the charged total directly. Falls back to the informational-only
  // corridor estimate below when the seller hasn't configured real options
  // (or the id didn't resolve), preserving prior behavior for those stores.
  const shippingOption = opts.shippingOptionId
    ? await resolveShippingOptionForOrder(opts.admin, opts.projectId, opts.shippingOptionId)
    : null;
  // Captured before the shipping fee is folded in — Joko Fulfillment's
  // commission is a share of the goods Kebu actually handles, not of the
  // shipping fee itself (see lib/shop/joko-fulfillment.ts).
  const subtotalBeforeShippingXof = totalXof;
  if (shippingOption && totalXof != null) {
    totalXof = totalXof + shippingOption.amountXof;
  }

  const shippingQuote =
    !shippingOption && opts.buyerCountry
      ? quoteShippingCorridor({
          fromCountry: sellerCountry,
          toCountry: opts.buyerCountry,
          goodsValueXof: totalXof,
        })
      : null;

  const insertOrder: Record<string, unknown> = {
    project_id: opts.projectId,
    product_id: primary.productId,
    product_name:
      opts.lines.length === 1
        ? primary.productName
        : `${opts.lines.length} items (cart)`,
    price_label: primary.priceLabel,
    quantity: opts.lines.reduce((s, l) => s + l.quantity, 0),
    customer_name: opts.customerName,
    customer_phone: opts.customerPhone,
    customer_note: [
      opts.customerNote,
      shippingOption
        ? `Shipping: ${shippingOption.label} · ${shippingOption.amountXof.toLocaleString("fr-FR")} XOF`
        : shippingQuote
          ? `Shipping: ${shippingQuote.summary} [${shippingQuote.trustLabel}]`
          : opts.buyerCountry
            ? `Ship to: ${opts.buyerCountry} (no corridor quote yet)`
            : "",
    ]
      .filter(Boolean)
      .join("\n")
      .slice(0, 400),
    payment_preference: opts.paymentPreference,
    status: "pending",
    channel: opts.channel ?? "whatsapp",
    order_number: orderNumber,
    ...giftCols,
  };
  if (opts.customerEmail) insertOrder.customer_email = opts.customerEmail;
  if (opts.customerUserId) insertOrder.customer_user_id = opts.customerUserId;
  if (primary.upc) insertOrder.product_upc = primary.upc;
  if (primary.sku) insertOrder.product_sku = primary.sku;
  if (discount) {
    insertOrder.discount_code = discount.code;
    insertOrder.discount_percent = discount.percent_off;
  }
  // Only on the plain insert path — not alongside a Joko Fulfillment
  // shippingOption, which is inserted by a different function below
  // (create_shop_order_with_fulfillment) that this does not extend.
  if (opts.orderType && shippingOption?.fulfillmentType !== "joko_fulfillment") {
    Object.assign(insertOrder, orderTypeColumnsForInsert(opts.orderType));
  }
  // Same rule as orderType above: the Joko Fulfillment branch inserts through
  // create_shop_order_with_fulfillment, whose allowlist is on owner hold (JOKO
  // task #43), so its snapshot is written by a follow-up update further down.
  const jokoFulfillment = shippingOption?.fulfillmentType === "joko_fulfillment";
  if (opts.deliveryAddress && !jokoFulfillment) insertOrder.delivery_address = opts.deliveryAddress;
  if (affiliateCode) insertOrder.affiliate_code = affiliateCode;
  if (giftCard && giftCardAmount > 0) {
    insertOrder.gift_card_code = giftCard.code;
    insertOrder.gift_card_amount_xof = giftCardAmount;
  }
  if (beforeDiscount != null) insertOrder.amount_xof_before_discount = beforeDiscount;
  if (totalXof != null) insertOrder.amount_xof = totalXof;
  if (opts.buyerCountry) insertOrder.buyer_country_code = opts.buyerCountry.toUpperCase();
  if (shippingOption) {
    insertOrder.shipping_option_id = shippingOption.id;
    insertOrder.shipping_option_label = shippingOption.label;
    insertOrder.shipping_amount_xof = shippingOption.amountXof;
  } else if (shippingQuote) {
    insertOrder.shipping_amount_xof = shippingQuote.amountXof;
    insertOrder.shipping_eta_min_days = shippingQuote.etaMinDays;
    insertOrder.shipping_eta_max_days = shippingQuote.etaMaxDays;
    insertOrder.shipping_corridor = shippingQuote.corridor;
    insertOrder.shipping_trust_label = shippingQuote.trustLabel;
    insertOrder.shipping_quote_version = shippingQuote.quoteVersion;
  }
  // Delivery recipient defaults to whoever actually receives the parcel —
  // the gift recipient for a gift order, the buyer otherwise.
  Object.assign(
    insertOrder,
    deliveryAddressColumnsForInsert(flatDeliveryAddress, {
      countryCode: opts.buyerCountry,
      recipientName: gift.isGift && gift.recipientName ? gift.recipientName : opts.customerName,
      recipientPhone: gift.isGift && gift.recipientPhone ? gift.recipientPhone : opts.customerPhone,
    }),
  );

  const itemRows = opts.lines.map((l, i) => ({
    product_id: l.productId,
    variant_id: l.variantId,
    variant_name: l.variantName,
    product_name: l.productName,
    product_upc: l.upc,
    product_sku: l.sku,
    price_label: l.priceLabel,
    price_xof: l.priceXof,
    quantity: l.quantity,
    line_amount_xof: l.lineAmountXof,
    sort_order: i,
  }));

  const commission = shippingOption?.fulfillmentType === "joko_fulfillment"
    ? computeJokoFulfillmentCommissionXof(subtotalBeforeShippingXof ?? 0, shippingOption.commissionBps) : null;
  const common = {p_attempt:opts.attemptId, p_fingerprint:opts.fingerprint, p_order:insertOrder, p_items:itemRows};
  const response = await (opts.walletCauris !== undefined
    ? opts.admin.rpc("buy_shop_cart_with_wallet", {...common, p_cauris:opts.walletCauris})
    : opts.admin.rpc("create_shop_cart_atomic", {
        ...common, p_discount:discount?.id??null, p_gift_card:giftCard?.id??null,
        p_gift_balance:giftCard?.balance_xof??null, p_commission:commission,
      })).then(result=>result,()=>({data:null,error:null}));
  if (opts.walletCauris !== undefined && response.error?.code === "P4004") {
    return {ok:false, insufficient:true, error:"Insufficient JOKKO wallet balance."};
  }
  const order=response.data;
  if(response.error||typeof order?.id!=="string"||typeof order.replayed!=="boolean"){
    const conflict=["P4001","P4002","P4003"].includes(response.error?.code??"");
    return {ok:false,conflict,error:response.error?.code==="P4001"
      ? "This checkout attempt is already tied to a different cart."
      : response.error?.code === "P4003" ? "This checkout attempt was closed during recovery. Review your cart and start a new attempt."
      : conflict ? "Stock, a discount, or gift-card credit changed. Review your cart."
      : "Checkout is unavailable or could not be confirmed. Retry the same cart before placing another order."};
  }

  if (!order.replayed && opts.deliveryAddress && jokoFulfillment) {
    // Not atomic with the insert (see above). Only writes a row that has no
    // address yet, so a retry can never overwrite what the buyer gave.
    const { error: addrError } = await opts.admin.from("shop_orders")
      .update({ delivery_address: opts.deliveryAddress })
      .eq("id", order.id).eq("project_id", opts.projectId).is("delivery_address", null);
    if (addrError) console.error("[shop] delivery address follow-up write failed", { orderId: order.id });
  }

  if (!order.replayed && affiliateCode) {
    try {
      await incrementAffiliateUse(opts.admin, opts.projectId, affiliateCode);
    } catch {
      /* best-effort */
    }
  }

  if (!order.replayed) try {
    const { upsertShopCustomerAfterOrder } = await import("@/lib/shop/customer-profiles");
    await upsertShopCustomerAfterOrder(opts.admin, {
      projectId: opts.projectId,
      phone: opts.customerPhone,
      email: opts.customerEmail ?? null,
    });
  } catch {
    /* profile build best-effort */
  }

  return {
    ok: true,
    orderId: order.id,
    replayed: order.replayed,
    ...(opts.walletCauris !== undefined ? {wallet:{paid:Number(order.paid_cauris),balance:Number(order.balance_cauris)}} : {}),
    orderNumber: order.order_number ?? orderNumber,
    amountXof: totalXof,
    discountPercent: discount?.percent_off ?? null,
    discountCode: discount?.code ?? null,
    giftCardCode: giftCard && giftCardAmount > 0 ? giftCard.code : null,
    giftCardAmountXof: giftCardAmount > 0 ? giftCardAmount : null,
    giftPublicId:
      typeof order.gift_public_id === "string" ? order.gift_public_id : null,
    shippingAmountXof: shippingOption?.amountXof ?? null,
    shippingLabel: shippingOption?.label ?? null,
  };
}

export async function upsertCartDraft(opts: {
  admin: SupabaseClient;
  projectId: string;
  subdomain: string;
  sessionKey: string;
  items: { productId: string; quantity: number }[];
  customerEmail?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  discountCode?: string | null;
  customerUserId?: string | null;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const row: Record<string, unknown> = {
    project_id: opts.projectId,
    subdomain: opts.subdomain,
    session_key: opts.sessionKey,
    items: opts.items,
    customer_email: opts.customerEmail ?? null,
    customer_name: opts.customerName ?? null,
    customer_phone: opts.customerPhone ?? null,
    discount_code: opts.discountCode ?? null,
    status: "open",
    last_seen_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  if (opts.customerUserId) row.customer_user_id = opts.customerUserId;

  const { error } = await opts.admin.from("shop_cart_drafts").upsert(row, {
    onConflict: "project_id,session_key",
  });
  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true };
}

export async function markCartDraftConverted(
  admin: SupabaseClient,
  projectId: string,
  sessionKey: string | undefined,
  orderId: string,
): Promise<void> {
  if (!sessionKey) return;
  await admin
    .from("shop_cart_drafts")
    .update({
      status: "converted",
      converted_order_id: orderId,
      updated_at: new Date().toISOString(),
    })
    .eq("project_id", projectId)
    .eq("session_key", sessionKey);
}
