import type { SupabaseClient } from "@supabase/supabase-js";
import { sendTransactionalEmail, type TransactionalKind, type TransactionalResult } from "@/lib/email/transactional";
import { formatDeliveryAddress, type DeliveryAddress } from "@/lib/shop/checkout-contact-policy";
import { paymentPreferenceLabel } from "@/lib/create/site-commerce";

/**
 * Buyer receipts. Two moments, each sent at most once per order (email_outbox
 * dedupe): "order_received" when the order is placed, "payment_confirmed" when a
 * verified payment webhook marks it paid. Branding comes from the shop's
 * published site (title, accent colour, logo), never from the request.
 */

export type ReceiptOrder = {
  id: string;
  project_id: string;
  order_number: string | null;
  customer_name: string | null;
  customer_email: string | null;
  payment_preference: string | null;
  payment_status: string | null;
  amount_xof: number | null;
  amount_xof_before_discount: number | null;
  discount_code: string | null;
  discount_percent: number | null;
  shipping_amount_xof: number | null;
  shipping_option_label: string | null;
  delivery_address: DeliveryAddress | null;
  fulfillment_kind: string | null;
  order_type: string | null;
  product_name: string | null;
  price_label: string | null;
  quantity: number | null;
};

export type ReceiptItem = { product_name: string; quantity: number; price_label: string | null; line_amount_xof: number | null };

export type ReceiptBranding = { shopName: string; accent: string; logoUrl: string | null; replyTo: string | null };

export type ReceiptContent = { subject: string; html: string; text: string };

const esc = (s: unknown) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const xof = (n: number | null | undefined) =>
  typeof n === "number" && Number.isFinite(n) ? `${new Intl.NumberFormat("fr-FR").format(n)} XOF` : "";

const safeColor = (c: unknown) => (typeof c === "string" && /^#[0-9a-f]{3,8}$/i.test(c.trim()) ? c.trim() : "#111111");
const safeHttpUrl = (u: unknown) => {
  if (typeof u !== "string" || !u.trim()) return null;
  try {
    const url = new URL(u.trim());
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
};

export function receiptBrandingFromSnapshot(snapshot: unknown, fallbackName: string, appBase: string): ReceiptBranding {
  const s = (snapshot ?? {}) as {
    title?: string;
    theme?: { accent?: string; primary?: string };
    seo?: { siteTitle?: string; logoUrl?: string; commerce?: { merchantEmail?: string } };
  };
  const logo = s.seo?.logoUrl?.startsWith("/") ? `${appBase.replace(/\/$/, "")}${s.seo.logoUrl}` : s.seo?.logoUrl;
  const replyTo = s.seo?.commerce?.merchantEmail?.trim();
  return {
    shopName: (s.seo?.siteTitle || s.title || fallbackName).trim().slice(0, 80),
    accent: safeColor(s.theme?.accent || s.theme?.primary),
    logoUrl: safeHttpUrl(logo),
    replyTo: replyTo && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(replyTo) ? replyTo : null,
  };
}

export function buildOrderReceipt(opts: {
  kind: TransactionalKind;
  order: ReceiptOrder;
  items: ReceiptItem[];
  branding: ReceiptBranding;
  trackingUrl: string | null;
}): ReceiptContent {
  const { order, branding, kind } = opts;
  const ref = order.order_number || order.id.slice(0, 8).toUpperCase();
  const paid = kind === "payment_confirmed";
  const items: ReceiptItem[] = opts.items.length
    ? opts.items
    : [{ product_name: order.product_name || "Order", quantity: order.quantity ?? 1, price_label: order.price_label, line_amount_xof: null }];
  const method = paymentPreferenceLabel(order.payment_preference ?? "whatsapp");
  const address = formatDeliveryAddress(order.delivery_address);
  const digital = order.fulfillment_kind === "digital" || order.fulfillment_kind === "mixed";
  const fulfilment =
    order.order_type === "pickup"
      ? "Pickup — the shop will tell you when it is ready."
      : order.order_type === "dine_in"
        ? "Dine-in"
        : address
          ? `Delivery to: ${address}`
          : "";

  const subject = paid
    ? `Payment confirmed — ${branding.shopName} order ${ref}`
    : `Order received — ${branding.shopName} order ${ref}`;
  const headline = paid ? "Payment confirmed" : "We received your order";
  const statusLine = paid
    ? `Your payment by ${method} is confirmed.`
    : order.payment_status === "awaiting_payment"
      ? `Waiting for your ${method} payment. You will get another email once it is confirmed.`
      : `Payment: ${method}. The shop will confirm with you.`;

  const rows = items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0">${esc(i.product_name)} × ${esc(i.quantity)}</td>` +
        `<td style="padding:6px 0;text-align:right">${esc(xof(i.line_amount_xof) || i.price_label || "")}</td></tr>`,
    )
    .join("");
  const extra: [string, string][] = [];
  if (order.discount_code) extra.push([`Discount ${order.discount_code}${order.discount_percent ? ` (−${order.discount_percent}%)` : ""}`, ""]);
  if (order.shipping_amount_xof) extra.push([`Shipping${order.shipping_option_label ? ` — ${order.shipping_option_label}` : ""}`, xof(order.shipping_amount_xof)]);
  const total = xof(order.amount_xof);

  const html = `<!doctype html><html><body style="margin:0;background:#f6f5f2;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#111">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:14px;overflow:hidden">
<tr><td style="background:${branding.accent};padding:18px 22px;color:#fff">
${branding.logoUrl ? `<img src="${esc(branding.logoUrl)}" alt="${esc(branding.shopName)}" height="36" style="display:block;max-height:36px;margin-bottom:8px">` : ""}
<div style="font-size:18px;font-weight:700">${esc(branding.shopName)}</div></td></tr>
<tr><td style="padding:22px">
<h1 style="margin:0 0 6px;font-size:20px">${esc(headline)}</h1>
<p style="margin:0 0 4px">Hi ${esc(order.customer_name || "there")}, order <strong>${esc(ref)}</strong>.</p>
<p style="margin:0 0 16px;color:#444">${esc(statusLine)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #eee;border-bottom:1px solid #eee;font-size:14px">${rows}
${extra.map(([k, v]) => `<tr><td style="padding:6px 0;color:#555">${esc(k)}</td><td style="padding:6px 0;text-align:right;color:#555">${esc(v)}</td></tr>`).join("")}
${total ? `<tr><td style="padding:8px 0;font-weight:700">Total</td><td style="padding:8px 0;text-align:right;font-weight:700">${esc(total)}</td></tr>` : ""}
</table>
${fulfilment ? `<p style="margin:14px 0 0;font-size:14px">${esc(fulfilment)}</p>` : ""}
${digital && paid ? `<p style="margin:8px 0 0;font-size:14px">Digital items: your download link is sent to this email.</p>` : ""}
${opts.trackingUrl ? `<p style="margin:18px 0 0"><a href="${esc(opts.trackingUrl)}" style="display:inline-block;background:${branding.accent};color:#fff;text-decoration:none;padding:10px 16px;border-radius:999px;font-weight:600">Track your order</a></p>` : ""}
<p style="margin:18px 0 0;font-size:12px;color:#777">Questions? Reply to this email${branding.replyTo ? "" : " or contact the shop"}. Sent by Kebu for ${esc(branding.shopName)}.</p>
</td></tr></table></td></tr></table></body></html>`;

  const text = [
    `${branding.shopName} — ${headline}`,
    `Order ${ref}`,
    statusLine,
    "",
    ...items.map((i) => `${i.product_name} x${i.quantity}  ${xof(i.line_amount_xof) || i.price_label || ""}`.trim()),
    ...extra.map(([k, v]) => `${k}  ${v}`.trim()),
    total ? `Total: ${total}` : "",
    fulfilment,
    digital && paid ? "Digital items: your download link is sent to this email." : "",
    opts.trackingUrl ? `Track your order: ${opts.trackingUrl}` : "",
  ]
    .filter((l) => l !== undefined)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n");

  return { subject, html, text };
}

/**
 * Load, build and send one receipt. Never throws — a receipt problem must not fail
 * checkout or a payment webhook. Safe to call more than once (deduped per order+kind).
 */
export async function sendOrderReceipt(
  admin: SupabaseClient,
  opts: { orderId: string; kind: TransactionalKind; appBase: string },
): Promise<TransactionalResult | { ok: false; error: string }> {
  try {
    const { data: order } = await admin
      .from("shop_orders")
      .select(
        "id, project_id, order_number, customer_name, customer_email, payment_preference, payment_status, amount_xof, amount_xof_before_discount, discount_code, discount_percent, shipping_amount_xof, shipping_option_label, delivery_address, fulfillment_kind, order_type, product_name, price_label, quantity",
      )
      .eq("id", opts.orderId)
      .maybeSingle();
    const o = order as ReceiptOrder | null;
    if (!o) return { ok: false, error: "Order not found." };
    if (!o.customer_email) return { ok: false, error: "Order has no email." };

    const [{ data: items }, { data: live }] = await Promise.all([
      admin
        .from("shop_order_items")
        .select("product_name, quantity, price_label, line_amount_xof, sort_order")
        .eq("order_id", o.id)
        .order("sort_order", { ascending: true }),
      admin.from("deployments").select("subdomain, snapshot").eq("project_id", o.project_id).eq("status", "live").maybeSingle(),
    ]);
    const appBase = opts.appBase.replace(/\/$/, "");
    const branding = receiptBrandingFromSnapshot((live as { snapshot?: unknown } | null)?.snapshot, "Your shop", appBase);
    const content = buildOrderReceipt({
      kind: opts.kind,
      order: o,
      items: ((items ?? []) as ReceiptItem[]).filter((i) => i.product_name),
      branding,
      trackingUrl: `${appBase}/sites/order-thanks?order=${encodeURIComponent(o.id)}`,
    });
    return await sendTransactionalEmail(admin, {
      kind: opts.kind,
      dedupeKey: `receipt:${opts.kind}:${o.id}`,
      to: o.customer_email,
      subject: content.subject,
      html: content.html,
      text: content.text,
      fromName: branding.shopName,
      replyTo: branding.replyTo,
      projectId: o.project_id,
      orderId: o.id,
    });
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : "Receipt failed." };
  }
}

/** App base URL the same way the checkout routes compute it. */
export function receiptAppBase(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "") ||
    (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000")
  );
}
