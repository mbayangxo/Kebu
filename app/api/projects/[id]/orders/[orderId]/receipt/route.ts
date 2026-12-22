import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import {
  buildShopReceipt,
  SHOP_ORDER_RECEIPT_ADDRESS_FIELDS,
  SHOP_ORDER_RECEIPT_FIELDS,
  type ShopOrderReceiptItemRow,
  type ShopOrderReceiptRow,
} from "@/lib/shop/receipt";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; orderId: string }> };

/** Merchant's own view of a paid order's receipt (record-keeping / support). */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, orderId } = await params;

  if (!/^[0-9a-f-]{36}$/i.test(orderId)) {
    return NextResponse.json({ error: "Invalid order id." }, { status: 400 });
  }

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "shop-order-receipt",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = access.db;

  let { data: order, error } = await db
    .from("shop_orders")
    .select(`${SHOP_ORDER_RECEIPT_FIELDS}, ${SHOP_ORDER_RECEIPT_ADDRESS_FIELDS}`)
    .eq("id", orderId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (error && /delivery_/i.test(error.message ?? "")) {
    const fallback = await db
      .from("shop_orders")
      .select(SHOP_ORDER_RECEIPT_FIELDS)
      .eq("id", orderId)
      .eq("project_id", projectId)
      .maybeSingle();
    order = fallback.data as typeof order;
    error = fallback.error;
  }

  if (error || !order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  const row = order as ShopOrderReceiptRow;
  if (row.payment_status !== "paid") {
    return NextResponse.json(
      { error: "Receipt is available once this order's payment is confirmed." },
      { status: 409 },
    );
  }

  const { data: items } = await db
    .from("shop_order_items")
    .select("product_name, variant_name, price_label, price_xof, quantity, line_amount_xof, sort_order")
    .eq("order_id", orderId)
    .order("sort_order", { ascending: true });

  const receipt = buildShopReceipt(
    row,
    (items ?? []) as ShopOrderReceiptItemRow[],
    typeof access.project.title === "string" ? access.project.title : "Kebu Shop",
  );

  return NextResponse.json({ receipt });
}
