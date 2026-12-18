import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { paymentPreferenceLabel, orderTypeLabel } from "@/lib/create/site-commerce";
import { parseXofFromLabel } from "@/lib/shop/cauris";
import { formatDeliveryAddressLines, readStoredDeliveryAddress } from "@/lib/shop/delivery-address";

/**
 * Merchant receipt for one order: the same model renders as a printable HTML
 * page, a PDF download and an email. It only states what the order row
 * records — it never invents tax, a paid status or a line price.
 */

export type ReceiptOrderRow = {
  id: string;
  order_number?: string | null;
  created_at: string;
  product_name: string;
  price_label?: string | null;
  quantity: number;
  customer_name: string;
  customer_phone: string;
  customer_email?: string | null;
  customer_note?: string | null;
  payment_preference?: string | null;
  payment_status?: string | null;
  /** Set when a sale completes (POS records "cash" or "joko" here). */
  payment_provider?: string | null;
  status: string;
  channel?: string | null;
  amount_xof?: number | null;
  amount_xof_before_discount?: number | null;
  discount_code?: string | null;
  discount_percent?: number | null;
  gift_card_code?: string | null;
  gift_card_amount_xof?: number | null;
  shipping_amount_xof?: number | null;
  shipping_option_label?: string | null;
  order_type?: string | null;
  table_number?: string | null;
  is_gift?: boolean | null;
  recipient_name?: string | null;
  delivery_address?: unknown;
};

export type ReceiptItemRow = {
  product_name: string;
  price_label?: string | null;
  price_xof?: number | null;
  quantity: number;
  line_amount_xof?: number | null;
};

export type Receipt = {
  shopName: string;
  orderNumber: string;
  issuedAt: string;
  status: string;
  customer: { name: string; phone: string; email: string | null };
  lines: { name: string; quantity: number; unit: string; amountXof: number | null }[];
  subtotalXof: number | null;
  discount: { code: string; percent: number; amountXof: number | null } | null;
  giftCard: { code: string; amountXof: number } | null;
  shipping: { label: string; amountXof: number } | null;
  totalXof: number | null;
  payment: { method: string; status: string };
  fulfilment: string;
  deliveryLines: string[];
  giftFor: string | null;
};

const xof = (n: number) => `${Math.round(n).toLocaleString("fr-FR").replace(/\u202f|\u00a0/g, " ")} XOF`;

export function buildReceipt(order: ReceiptOrderRow, items: ReceiptItemRow[], shopName: string): Receipt {
  const lines = (items.length
    ? items
    : [{ product_name: order.product_name, price_label: order.price_label, quantity: order.quantity, line_amount_xof: null }]
  ).map((it) => ({
    name: it.product_name,
    quantity: it.quantity,
    unit: it.price_label?.trim() || "",
    amountXof:
      typeof it.line_amount_xof === "number"
        ? it.line_amount_xof
        : typeof it.price_xof === "number"
          ? it.price_xof * it.quantity
          : (() => {
              const unit = parseXofFromLabel(it.price_label ?? "");
              return unit != null ? unit * it.quantity : null;
            })(),
  }));
  const subtotalXof =
    typeof order.amount_xof_before_discount === "number"
      ? order.amount_xof_before_discount
      : lines.every((l) => l.amountXof != null) && lines.length
        ? lines.reduce((s, l) => s + (l.amountXof ?? 0), 0)
        : null;
  const discount =
    order.discount_code && typeof order.discount_percent === "number"
      ? {
          code: order.discount_code,
          percent: order.discount_percent,
          amountXof: subtotalXof != null ? Math.round((subtotalXof * order.discount_percent) / 100) : null,
        }
      : null;
  const address = readStoredDeliveryAddress(order.delivery_address);
  const fulfilment = order.channel === "pos"
    ? "In store"
    : order.order_type
      ? `${orderTypeLabel(order.order_type)}${order.table_number ? ` · Table ${order.table_number}` : ""}`
      : address
        ? "Delivery"
        : "";
  return {
    shopName: shopName.trim() || "Shop",
    orderNumber: order.order_number?.trim() || order.id.slice(0, 8).toUpperCase(),
    issuedAt: order.created_at,
    status: order.status,
    customer: { name: order.customer_name, phone: order.customer_phone, email: order.customer_email ?? null },
    lines,
    subtotalXof,
    discount,
    giftCard:
      order.gift_card_code && typeof order.gift_card_amount_xof === "number" && order.gift_card_amount_xof > 0
        ? { code: order.gift_card_code, amountXof: order.gift_card_amount_xof }
        : null,
    shipping:
      typeof order.shipping_amount_xof === "number"
        ? { label: order.shipping_option_label?.trim() || "Shipping", amountXof: order.shipping_amount_xof }
        : null,
    totalXof: typeof order.amount_xof === "number" ? order.amount_xof : null,
    payment: {
      method:
        order.channel === "pos"
          ? order.payment_provider === "joko" || order.payment_preference === "joko" ? "JOKO (in store)" : "Cash (in store)"
          : order.payment_preference ? paymentPreferenceLabel(order.payment_preference) : "Not recorded",
      status: order.payment_status === "paid" ? "Paid" : order.payment_status === "refunded" ? "Refunded" : "Not paid yet",
    },
    fulfilment,
    deliveryLines: address ? formatDeliveryAddressLines(address) : [],
    giftFor: order.is_gift && order.recipient_name ? order.recipient_name : null,
  };
}

function totalsRows(r: Receipt): [string, string][] {
  const rows: [string, string][] = [];
  if (r.subtotalXof != null) rows.push(["Subtotal", xof(r.subtotalXof)]);
  if (r.discount) rows.push([`Discount ${r.discount.code} (${r.discount.percent}%)`, r.discount.amountXof != null ? `−${xof(r.discount.amountXof)}` : `${r.discount.percent}%`]);
  if (r.giftCard) rows.push([`Gift card ${r.giftCard.code}`, `−${xof(r.giftCard.amountXof)}`]);
  if (r.shipping) rows.push([r.shipping.label, r.shipping.amountXof > 0 ? xof(r.shipping.amountXof) : "Free"]);
  rows.push(["Total", r.totalXof != null ? xof(r.totalXof) : "Confirm with the shop"]);
  return rows;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const dateLabel = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
};

/** Self-contained printable page: inline styles only, no scripts, no remote assets. */
export function receiptHtml(r: Receipt): string {
  const lineRows = r.lines
    .map(
      (l) => `<tr><td>${esc(l.name)}${l.unit ? `<div class="muted">${esc(l.unit)} each</div>` : ""}</td><td class="num">${l.quantity}</td><td class="num">${l.amountXof != null ? esc(xof(l.amountXof)) : "—"}</td></tr>`,
    )
    .join("");
  const totals = totalsRows(r)
    .map(([k, v], i, all) => `<tr class="${i === all.length - 1 ? "grand" : ""}"><td colspan="2">${esc(k)}</td><td class="num">${esc(v)}</td></tr>`)
    .join("");
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Receipt ${esc(r.orderNumber)} · ${esc(r.shopName)}</title>
<style>
:root{color-scheme:light}
body{margin:0;background:#f4f1ec;font:14px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1d1a16}
main{max-width:640px;margin:24px auto;background:#fff;border:1px solid #e6e0d6;border-radius:14px;padding:28px}
h1{margin:0;font-size:22px}
.muted{color:#6b645a;font-size:12px}
header{display:flex;justify-content:space-between;gap:16px;flex-wrap:wrap;border-bottom:1px solid #eee6da;padding-bottom:16px}
.tag{display:inline-block;border:1px solid #d9d1c4;border-radius:999px;padding:2px 10px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
section{margin-top:18px}
h2{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#6b645a;margin:0 0 6px}
table{width:100%;border-collapse:collapse}
td{padding:7px 0;border-bottom:1px solid #f0ebe3;vertical-align:top}
.num{text-align:right;white-space:nowrap;padding-left:12px}
.grand td{font-weight:800;font-size:16px;border-bottom:0;padding-top:10px}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:18px}
@media (max-width:520px){main{margin:0;border-radius:0;border:0;padding:20px}.cols{grid-template-columns:1fr}}
@media print{body{background:#fff}main{margin:0;border:0;border-radius:0;max-width:none;padding:0}@page{margin:14mm}}
</style></head><body><main>
<header><div><h1>${esc(r.shopName)}</h1><div class="muted">Receipt · Order ${esc(r.orderNumber)}</div><div class="muted">${esc(dateLabel(r.issuedAt))}</div></div>
<div><span class="tag">${esc(r.payment.status)}</span></div></header>
<section class="cols"><div><h2>Customer</h2><div>${esc(r.customer.name)}</div><div class="muted">${esc(r.customer.phone)}</div>${r.customer.email ? `<div class="muted">${esc(r.customer.email)}</div>` : ""}${r.giftFor ? `<div class="muted">Gift for ${esc(r.giftFor)}</div>` : ""}</div>
<div><h2>Payment</h2><div>${esc(r.payment.method)}</div><div class="muted">${esc(r.payment.status)}</div>${r.fulfilment ? `<h2 style="margin-top:10px">Fulfilment</h2><div>${esc(r.fulfilment)}</div>` : ""}</div></section>
${r.deliveryLines.length ? `<section><h2>Deliver to</h2>${r.deliveryLines.map((l) => `<div>${esc(l)}</div>`).join("")}</section>` : ""}
<section><h2>Items</h2><table><tbody>${lineRows}${totals}</tbody></table></section>
<section class="muted">Issued by ${esc(r.shopName)} through Kebu. Payment status reflects what the shop's payment provider has confirmed.</section>
</main></body></html>`;
}

export function receiptText(r: Receipt): string {
  const out = [
    `${r.shopName} — receipt for order ${r.orderNumber}`,
    dateLabel(r.issuedAt),
    "",
    ...r.lines.map((l) => `${l.quantity} × ${l.name}${l.amountXof != null ? ` — ${xof(l.amountXof)}` : l.unit ? ` — ${l.unit} each` : ""}`),
    "",
    ...totalsRows(r).map(([k, v]) => `${k}: ${v}`),
    `Payment: ${r.payment.method} (${r.payment.status})`,
  ];
  if (r.fulfilment) out.push(`Fulfilment: ${r.fulfilment}`);
  if (r.deliveryLines.length) out.push("", "Deliver to:", ...r.deliveryLines);
  return out.join("\n");
}

/** Standard PDF fonts are WinAnsi only: keep accents they support, transliterate the rest. */
export function pdfSafe(s: string): string {
  return s
    .replace(/[\u2212\u2010-\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2192/g, "->")
    .replace(/[\u202f\u00a0]/g, " ")
    .replace(/[ŋŊ]/g, (c) => (c === "ŋ" ? "ng" : "NG"))
    .normalize("NFC")
    .replace(/[^\x20-\x7e\u00a1-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u20ac\u2022\u2026]/g, (c) =>
      c.normalize("NFD").replace(/[\u0300-\u036f]/g, "") || "?",
    );
}

export async function receiptPdf(r: Receipt): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfSafe(`Receipt ${r.orderNumber} - ${r.shopName}`));
  doc.setCreator("Kebu");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595, H = 842, M = 48;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const ink = rgb(0.11, 0.1, 0.09), muted = rgb(0.42, 0.39, 0.35);
  const ensure = (h: number) => {
    if (y - h < M) {
      page = doc.addPage([W, H]);
      y = H - M;
    }
  };
  const text = (s: string, x: number, size: number, f: PDFFont = font, color = ink) =>
    page.drawText(pdfSafe(s), { x, y, size, font: f, color });
  const right = (s: string, xRight: number, size: number, f: PDFFont = font) =>
    text(s, xRight - f.widthOfTextAtSize(pdfSafe(s), size), size, f);
  const wrap = (s: string, size: number, maxW: number, f: PDFFont = font) => {
    const words = pdfSafe(s).split(/\s+/);
    const out: string[] = [];
    let cur = "";
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (f.widthOfTextAtSize(next, size) > maxW && cur) {
        out.push(cur);
        cur = w;
      } else cur = next;
    }
    if (cur) out.push(cur);
    return out;
  };

  text(r.shopName, M, 20, bold);
  right(r.payment.status.toUpperCase(), W - M, 10, bold);
  y -= 18;
  text(`Receipt - Order ${r.orderNumber}`, M, 10, font, muted);
  y -= 13;
  text(dateLabel(r.issuedAt), M, 10, font, muted);
  y -= 24;

  const col = (title: string, rows: string[], x: number, startY: number) => {
    let yy = startY;
    page.drawText(pdfSafe(title.toUpperCase()), { x, y: yy, size: 8, font: bold, color: muted });
    yy -= 13;
    for (const row of rows) for (const l of wrap(row, 10, 230)) {
      page.drawText(l, { x, y: yy, size: 10, font, color: ink });
      yy -= 13;
    }
    return yy;
  };
  const leftEnd = col("Customer", [r.customer.name, r.customer.phone, ...(r.customer.email ? [r.customer.email] : []), ...(r.giftFor ? [`Gift for ${r.giftFor}`] : [])], M, y);
  const rightEnd = col("Payment", [r.payment.method, r.payment.status, ...(r.fulfilment ? [`Fulfilment: ${r.fulfilment}`] : [])], W / 2, y);
  y = Math.min(leftEnd, rightEnd) - 10;

  if (r.deliveryLines.length) {
    ensure(20 + r.deliveryLines.length * 13);
    y = col("Deliver to", r.deliveryLines, M, y) - 10;
  }

  ensure(30);
  text("ITEMS", M, 8, bold, muted);
  y -= 14;
  for (const l of r.lines) {
    const nameLines = wrap(`${l.name}${l.unit ? ` (${l.unit} each)` : ""}`, 10, 330);
    ensure(nameLines.length * 13 + 8);
    nameLines.forEach((nl, i) => {
      page.drawText(nl, { x: M, y: y - i * 13, size: 10, font, color: ink });
    });
    right(`x${l.quantity}`, 430, 10);
    right(l.amountXof != null ? xof(l.amountXof) : "-", W - M, 10);
    y -= nameLines.length * 13 + 6;
    page.drawLine({ start: { x: M, y: y + 3 }, end: { x: W - M, y: y + 3 }, thickness: 0.5, color: rgb(0.92, 0.9, 0.86) });
  }
  y -= 6;
  const totals = totalsRows(r);
  totals.forEach(([k, v], i) => {
    const last = i === totals.length - 1;
    ensure(18);
    text(k, M, last ? 12 : 10, last ? bold : font);
    right(v, W - M, last ? 12 : 10, last ? bold : font);
    y -= last ? 20 : 15;
  });
  y -= 10;
  ensure(14);
  text(`Issued by ${r.shopName} through Kebu. Payment status reflects what the payment provider confirmed.`, M, 8, font, muted);
  return doc.save();
}

export function receiptFileName(r: Receipt, ext: "pdf" | "html"): string {
  const safe = r.orderNumber.replace(/[^A-Za-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "order";
  return `receipt-${safe}.${ext}`;
}
