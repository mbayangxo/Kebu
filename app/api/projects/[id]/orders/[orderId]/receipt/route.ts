import { NextResponse } from "next/server";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { logCreate, requireUser } from "@/lib/create/auth";
import { sendCampaignEmail } from "@/lib/email/send-campaign";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import {
  buildReceipt,
  receiptFileName,
  receiptHtml,
  receiptPdf,
  receiptText,
  type ReceiptItemRow,
  type ReceiptOrderRow,
} from "@/lib/shop/order-receipt";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; orderId: string }> };
const uuid = z.string().uuid();

/**
 * Merchant receipt for one order — view, print, download (PDF or HTML) and
 * resend. Same authorization as the Orders panel (owner, editor seat, shop
 * team, logged support session). Resending emails the customer, so support
 * sessions may view but never resend on the shop's behalf.
 */
async function load(projectId: string, orderId: string) {
  const auth = await requireUser();
  if ("error" in auth) return { error: auth.error };
  if (!uuid.safeParse(projectId).success || !uuid.safeParse(orderId).success) {
    return { error: NextResponse.json({ error: "Order not found." }, { status: 404 }) };
  }
  const access = await assertShopProjectAccess(auth.supabase, {
    userId: auth.user.id,
    email: auth.user.email,
    projectId,
    action: "shop-order-receipt",
  });
  if (!access) return { error: NextResponse.json({ error: "Order not found." }, { status: 404 }) };
  const db = access.db as SupabaseClient;
  const { data: order, error } = await db
    .from("shop_orders")
    .select("*")
    .eq("id", orderId)
    .eq("project_id", projectId)
    .maybeSingle();
  if (error) return { error: NextResponse.json({ error: "Could not load this order." }, { status: 500 }) };
  if (!order) return { error: NextResponse.json({ error: "Order not found." }, { status: 404 }) };

  let items: ReceiptItemRow[] = [];
  const full = await db
    .from("shop_order_items")
    .select("product_name, price_label, price_xof, quantity, line_amount_xof, sort_order")
    .eq("order_id", orderId)
    .order("sort_order", { ascending: true });
  if (!full.error) items = (full.data ?? []) as ReceiptItemRow[];
  else {
    const basic = await db
      .from("shop_order_items")
      .select("product_name, price_label, quantity, sort_order")
      .eq("order_id", orderId)
      .order("sort_order", { ascending: true });
    items = (basic.data ?? []) as ReceiptItemRow[];
  }
  const receipt = buildReceipt(order as ReceiptOrderRow, items, String(access.project.title ?? ""));
  return { receipt, order: order as ReceiptOrderRow, access, user: auth.user };
}

export async function GET(req: Request, { params }: Params) {
  const { id, orderId } = await params;
  const loaded = await load(id, orderId);
  if ("error" in loaded) return loaded.error;
  const { receipt } = loaded;
  const format = new URL(req.url).searchParams.get("format") ?? "html";
  const download = new URL(req.url).searchParams.get("download") === "1";
  const privateHeaders = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" };

  if (format === "pdf") {
    const bytes = await receiptPdf(receipt);
    return new NextResponse(Buffer.from(bytes), {
      headers: {
        ...privateHeaders,
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${receiptFileName(receipt, "pdf")}"`,
      },
    });
  }
  return new NextResponse(receiptHtml(receipt), {
    headers: {
      ...privateHeaders,
      "Content-Type": "text/html; charset=utf-8",
      // Shown in a same-origin frame in the Orders panel; never framed elsewhere.
      "X-Frame-Options": "SAMEORIGIN",
      ...(download ? { "Content-Disposition": `attachment; filename="${receiptFileName(receipt, "html")}"` } : {}),
    },
  });
}

/** Resend the receipt to the email on the order. */
export async function POST(req: Request, { params }: Params) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const { id, orderId } = await params;
  const loaded = await load(id, orderId);
  if ("error" in loaded) return loaded.error;
  const { receipt, order, access } = loaded;
  if (access.via === "support") {
    return NextResponse.json({ error: "Support sessions can view receipts but not email customers." }, { status: 403 });
  }
  const to = order.customer_email?.trim().toLowerCase();
  if (!to || !to.includes("@")) {
    return NextResponse.json({ error: "This order has no customer email. Share the PDF on WhatsApp instead." }, { status: 409 });
  }
  const from = process.env.RESEND_FROM_EMAIL?.trim() || process.env.CAMPAIGN_FROM_EMAIL?.trim() || "orders@kebu.africa";
  // Ten-minute bucket: a double click sends once, a deliberate resend later sends again.
  const bucket = Math.floor(Date.now() / 600_000);
  const sent = await sendCampaignEmail({
    to,
    from,
    fromName: receipt.shopName.slice(0, 60),
    subject: `Your receipt — order ${receipt.orderNumber}`,
    html: receiptHtml(receipt),
    text: receiptText(receipt),
    idempotencyKey: `receipt:${orderId}:${bucket}`,
  }).catch(() => false);
  logCreate("shop.receipt_resend", { projectId: id, orderId, sent });
  if (!sent) {
    return NextResponse.json(
      { error: "Email could not be sent. Email delivery may not be set up yet — download the PDF and share it instead." },
      { status: 503 },
    );
  }
  return NextResponse.json({ sent: true, to });
}
