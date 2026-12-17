import type { SupabaseClient } from "@supabase/supabase-js";
import { sendCampaignEmail } from "@/lib/email/send-campaign";

/**
 * Automatic receipt for a paid Shop order (physical-goods merchant orders —
 * the `shop_orders` system; NOT the digital-asset/template marketplaces,
 * which already have their own buyer-immutable receipt rows).
 *
 * No invented receipt-number scheme: `order_number` (already allocated by
 * allocateShopOrderNumber() at checkout, present on every order created
 * since migration 20261103) IS the receipt reference. Everything else here
 * is read straight off the real, already-paid order row — nothing is
 * fabricated.
 */

export type ShopReceiptItem = {
  productName: string;
  variantName: string | null;
  quantity: number;
  priceLabel: string;
  priceXof: number | null;
  lineAmountXof: number | null;
};

export type ShopReceiptDeliveryAddress = {
  recipientName: string | null;
  phone: string | null;
  countryCode: string | null;
  city: string | null;
  addressLine: string | null;
  landmark: string | null;
  instructions: string | null;
};

export type ShopReceipt = {
  orderId: string;
  orderNumber: string | null;
  businessName: string;
  paidAt: string | null;
  createdAt: string;
  paymentStatus: string;
  paymentProvider: string | null;
  providerReference: string | null;
  currencyLabel: string;
  customerName: string;
  customerEmail: string | null;
  customerPhone: string;
  isGift: boolean;
  recipientName: string | null;
  items: ShopReceiptItem[];
  subtotalXof: number | null;
  discountCode: string | null;
  discountPercent: number | null;
  giftCardCode: string | null;
  giftCardAmountXof: number | null;
  shippingAmountXof: number | null;
  shippingLabel: string | null;
  totalXof: number | null;
  deliveryAddress: ShopReceiptDeliveryAddress | null;
};

/** Raw shape read off shop_orders — see loadShopReceipt()'s select list. */
export type ShopOrderReceiptRow = {
  id: string;
  project_id: string;
  order_number: string | null;
  product_name: string;
  price_label: string | null;
  quantity: number;
  customer_name: string;
  customer_phone: string;
  customer_email: string | null;
  payment_status: string | null;
  payment_provider: string | null;
  provider_reference: string | null;
  joko_reference: string | null;
  amount_xof: number | null;
  amount_xof_before_discount: number | null;
  discount_code: string | null;
  discount_percent: number | null;
  gift_card_code: string | null;
  gift_card_amount_xof: number | null;
  shipping_amount_xof: number | null;
  shipping_option_label: string | null;
  is_gift: boolean | null;
  recipient_name: string | null;
  created_at: string;
  updated_at: string;
  delivery_recipient_name?: string | null;
  delivery_phone?: string | null;
  delivery_country_code?: string | null;
  delivery_city?: string | null;
  delivery_address_line?: string | null;
  delivery_landmark?: string | null;
  delivery_instructions?: string | null;
};

export type ShopOrderReceiptItemRow = {
  product_name: string;
  variant_name?: string | null;
  price_label: string | null;
  price_xof: number | null;
  quantity: number;
  line_amount_xof: number | null;
};

export const SHOP_ORDER_RECEIPT_FIELDS =
  "id, project_id, order_number, product_name, price_label, quantity, customer_name, customer_phone, customer_email, " +
  "payment_status, payment_provider, provider_reference, joko_reference, amount_xof, amount_xof_before_discount, " +
  "discount_code, discount_percent, gift_card_code, gift_card_amount_xof, shipping_amount_xof, shipping_option_label, " +
  "is_gift, recipient_name, created_at, updated_at";

export const SHOP_ORDER_RECEIPT_ADDRESS_FIELDS =
  "delivery_recipient_name, delivery_phone, delivery_country_code, delivery_city, delivery_address_line, delivery_landmark, delivery_instructions";

/** Pure: turns the raw order + item rows into a receipt. No DB/network access. */
export function buildShopReceipt(
  order: ShopOrderReceiptRow,
  items: ShopOrderReceiptItemRow[],
  businessName: string,
): ShopReceipt {
  const hasAddress = Boolean(order.delivery_address_line?.trim() || order.delivery_city?.trim());
  const subtotal =
    items.length && items.every((i) => i.line_amount_xof != null)
      ? items.reduce((s, i) => s + (i.line_amount_xof ?? 0), 0)
      : order.amount_xof_before_discount ?? null;
  return {
    orderId: order.id,
    orderNumber: order.order_number,
    businessName,
    paidAt: order.payment_status === "paid" ? order.updated_at : null,
    createdAt: order.created_at,
    paymentStatus: order.payment_status ?? "unpaid",
    paymentProvider: order.payment_provider,
    providerReference: order.provider_reference ?? order.joko_reference ?? null,
    currencyLabel: order.payment_provider === "joko" ? "CAURIS" : "XOF",
    customerName: order.customer_name,
    customerEmail: order.customer_email,
    customerPhone: order.customer_phone,
    isGift: order.is_gift === true,
    recipientName: order.recipient_name,
    items: items.length
      ? items.map((i) => ({
          productName: i.product_name,
          variantName: i.variant_name ?? null,
          quantity: i.quantity,
          priceLabel: i.price_label ?? "",
          priceXof: i.price_xof,
          lineAmountXof: i.line_amount_xof,
        }))
      : [
          {
            productName: order.product_name,
            variantName: null,
            quantity: order.quantity,
            priceLabel: order.price_label ?? "",
            priceXof: null,
            lineAmountXof: null,
          },
        ],
    subtotalXof: subtotal,
    discountCode: order.discount_code,
    discountPercent: order.discount_percent,
    giftCardCode: order.gift_card_code,
    giftCardAmountXof: order.gift_card_amount_xof,
    shippingAmountXof: order.shipping_amount_xof,
    shippingLabel: order.shipping_option_label,
    totalXof: order.amount_xof,
    deliveryAddress: hasAddress
      ? {
          recipientName: order.delivery_recipient_name ?? null,
          phone: order.delivery_phone ?? null,
          countryCode: order.delivery_country_code ?? null,
          city: order.delivery_city ?? null,
          addressLine: order.delivery_address_line ?? null,
          landmark: order.delivery_landmark ?? null,
          instructions: order.delivery_instructions ?? null,
        }
      : null,
  };
}

function receiptPlainText(r: ShopReceipt): string {
  const lines = [
    `Receipt — ${r.businessName}`,
    r.orderNumber ? `Order ${r.orderNumber}` : `Order ${r.orderId.slice(0, 8).toUpperCase()}`,
    r.paidAt ? `Paid ${new Date(r.paidAt).toLocaleString()}` : "Not yet paid",
    "",
    ...r.items.map(
      (i) =>
        `${i.quantity}× ${i.productName}${i.variantName ? ` (${i.variantName})` : ""}${
          i.priceLabel ? ` — ${i.priceLabel}` : ""
        }`,
    ),
    "",
  ];
  if (r.discountCode) lines.push(`Discount ${r.discountCode} (-${r.discountPercent ?? 0}%)`);
  if (r.giftCardAmountXof) lines.push(`Gift card ${r.giftCardCode ?? ""}: -${r.giftCardAmountXof} ${r.currencyLabel}`);
  if (r.shippingAmountXof != null) lines.push(`Shipping: ${r.shippingAmountXof} ${r.currencyLabel}`);
  if (r.totalXof != null) lines.push(`Total: ${r.totalXof.toLocaleString("fr-FR")} ${r.currencyLabel}`);
  if (r.paymentProvider) lines.push(`Paid via ${r.paymentProvider}${r.providerReference ? ` · ref ${r.providerReference}` : ""}`);
  if (r.deliveryAddress) {
    lines.push(
      "",
      "Delivery address:",
      [r.deliveryAddress.recipientName, r.deliveryAddress.phone].filter(Boolean).join(" · "),
      [r.deliveryAddress.addressLine, r.deliveryAddress.city, r.deliveryAddress.countryCode]
        .filter(Boolean)
        .join(", "),
    );
    if (r.deliveryAddress.landmark) lines.push(`Landmark: ${r.deliveryAddress.landmark}`);
  }
  return lines.filter((l) => l !== undefined).join("\n");
}

function receiptHtml(r: ShopReceipt): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const itemRows = r.items
    .map(
      (i) =>
        `<tr><td style="padding:4px 8px">${i.quantity}×</td><td style="padding:4px 8px">${esc(i.productName)}${
          i.variantName ? ` (${esc(i.variantName)})` : ""
        }</td><td style="padding:4px 8px;text-align:right">${esc(i.priceLabel || "")}</td></tr>`,
    )
    .join("");
  const total =
    r.totalXof != null
      ? `<p style="font-weight:700">Total: ${r.totalXof.toLocaleString("fr-FR")} ${r.currencyLabel}</p>`
      : "";
  const address = r.deliveryAddress
    ? `<p><strong>Deliver to:</strong><br/>${esc(
        [r.deliveryAddress.recipientName, r.deliveryAddress.phone].filter(Boolean).join(" · "),
      )}<br/>${esc(
        [r.deliveryAddress.addressLine, r.deliveryAddress.city, r.deliveryAddress.countryCode]
          .filter(Boolean)
          .join(", "),
      )}${r.deliveryAddress.landmark ? `<br/>Landmark: ${esc(r.deliveryAddress.landmark)}` : ""}</p>`
    : "";
  return `<div style="font-family:system-ui,sans-serif;max-width:480px">
    <h2 style="margin:0 0 4px">${esc(r.businessName)}</h2>
    <p style="margin:0 0 12px;color:#555">Receipt for order ${esc(r.orderNumber ?? r.orderId.slice(0, 8).toUpperCase())}${
      r.paidAt ? ` · paid ${esc(new Date(r.paidAt).toLocaleString())}` : ""
    }</p>
    <table style="border-collapse:collapse;width:100%">${itemRows}</table>
    ${total}
    ${address}
    <p style="color:#777;font-size:12px">Thank you for your order.</p>
  </div>`;
}

/**
 * Best-effort, idempotent receipt email on payment completion. Uses the same
 * real Resend sender every other Shop customer notification already uses
 * (lib/email/send-campaign.ts, gated by RESEND_API_KEY) — never a fake send.
 * Honest no-ops, never throws: not paid, no email on file, already sent, or
 * no RESEND_API_KEY configured are all silent no-ops (not errors), matching
 * every other fire-and-forget notification in this file's webhook callers.
 */
export async function sendShopOrderReceiptEmail(
  admin: SupabaseClient,
  orderId: string,
): Promise<{ sent: boolean; reason?: string }> {
  try {
    const { data: order, error } = await admin
      .from("shop_orders")
      .select(`${SHOP_ORDER_RECEIPT_FIELDS}, receipt_emailed_at, ${SHOP_ORDER_RECEIPT_ADDRESS_FIELDS}`)
      .eq("id", orderId)
      .maybeSingle();
    if (error || !order) return { sent: false, reason: "order_not_found" };
    const row = order as ShopOrderReceiptRow & { receipt_emailed_at?: string | null };
    if (row.payment_status !== "paid") return { sent: false, reason: "not_paid" };
    if (row.receipt_emailed_at) return { sent: false, reason: "already_sent" };
    if (!row.customer_email?.includes("@")) return { sent: false, reason: "no_email" };

    const [{ data: items }, { data: project }] = await Promise.all([
      admin
        .from("shop_order_items")
        .select("product_name, variant_name, price_label, price_xof, quantity, line_amount_xof, sort_order")
        .eq("order_id", orderId)
        .order("sort_order", { ascending: true }),
      admin.from("projects").select("title").eq("id", row.project_id).maybeSingle(),
    ]);

    const receipt = buildShopReceipt(row, items ?? [], (project?.title as string) || "Kebu Shop");
    const from =
      process.env.RESEND_FROM_EMAIL?.trim() || process.env.CAMPAIGN_FROM_EMAIL?.trim() || "orders@kebu.africa";
    const sent = await sendCampaignEmail({
      to: row.customer_email.trim().toLowerCase(),
      from,
      fromName: receipt.businessName.slice(0, 60),
      subject: `Receipt — order ${receipt.orderNumber ?? orderId.slice(0, 8).toUpperCase()}`,
      text: receiptPlainText(receipt),
      html: receiptHtml(receipt),
      idempotencyKey: `shop-receipt-${orderId}`,
    });
    if (!sent) return { sent: false, reason: "email_unavailable" };

    await admin
      .from("shop_orders")
      .update({ receipt_emailed_at: new Date().toISOString() })
      .eq("id", orderId)
      .is("receipt_emailed_at", null);
    return { sent: true };
  } catch {
    // Fire-and-forget — never blocks a payment webhook response.
    return { sent: false, reason: "error" };
  }
}
