import { describe, expect, it, vi, beforeEach } from "vitest";

const sendCampaignEmail = vi.fn();
vi.mock("@/lib/email/send-campaign", () => ({
  sendCampaignEmail: (...args: unknown[]) => sendCampaignEmail(...args),
}));

import { buildShopReceipt, sendShopOrderReceiptEmail, type ShopOrderReceiptRow } from "@/lib/shop/receipt";

const baseOrder: ShopOrderReceiptRow = {
  id: "order-1",
  project_id: "proj-1",
  order_number: "ORD-0012",
  product_name: "Robe wax",
  price_label: "16,000 XOF",
  quantity: 1,
  customer_name: "Awa",
  customer_phone: "221770000000",
  customer_email: "buyer@example.test",
  payment_status: "paid",
  payment_provider: "paystack",
  provider_reference: "ref-123",
  joko_reference: null,
  amount_xof: 16000,
  amount_xof_before_discount: 16000,
  discount_code: null,
  discount_percent: null,
  gift_card_code: null,
  gift_card_amount_xof: null,
  shipping_amount_xof: null,
  shipping_option_label: null,
  is_gift: false,
  recipient_name: null,
  created_at: "2026-12-10T10:00:00.000Z",
  updated_at: "2026-12-10T10:05:00.000Z",
  delivery_recipient_name: "Awa",
  delivery_phone: "221770000000",
  delivery_country_code: "SN",
  delivery_city: "Dakar",
  delivery_address_line: "Sacré-Coeur 3, Villa 12",
  delivery_landmark: "Near the mosque",
  delivery_instructions: "",
};

describe("buildShopReceipt (pure)", () => {
  it("reuses order_number as the receipt reference — no invented numbering scheme", () => {
    const receipt = buildShopReceipt(baseOrder, [], "Kebu Shop demo");
    expect(receipt.orderNumber).toBe("ORD-0012");
    expect(receipt.businessName).toBe("Kebu Shop demo");
    expect(receipt.paidAt).toBe("2026-12-10T10:05:00.000Z");
    expect(receipt.totalXof).toBe(16000);
    expect(receipt.currencyLabel).toBe("XOF");
  });

  it("falls back to the order's own product/quantity when there are no line items", () => {
    const receipt = buildShopReceipt(baseOrder, [], "Kebu Shop demo");
    expect(receipt.items).toEqual([
      { productName: "Robe wax", variantName: null, quantity: 1, priceLabel: "16,000 XOF", priceXof: null, lineAmountXof: null },
    ]);
  });

  it("prefers real shop_order_items rows when present, and sums them for the subtotal", () => {
    const receipt = buildShopReceipt(
      baseOrder,
      [
        { product_name: "Robe wax", variant_name: null, price_label: "10,000 XOF", price_xof: 10000, quantity: 1, line_amount_xof: 10000 },
        { product_name: "Casquette", variant_name: "Rouge", price_label: "6,000 XOF", price_xof: 6000, quantity: 1, line_amount_xof: 6000 },
      ],
      "Kebu Shop demo",
    );
    expect(receipt.items).toHaveLength(2);
    expect(receipt.items[1]).toMatchObject({ productName: "Casquette", variantName: "Rouge" });
    expect(receipt.subtotalXof).toBe(16000);
  });

  it("carries the delivery address through when the order has one", () => {
    const receipt = buildShopReceipt(baseOrder, [], "Kebu Shop demo");
    expect(receipt.deliveryAddress).toEqual({
      recipientName: "Awa",
      phone: "221770000000",
      countryCode: "SN",
      city: "Dakar",
      addressLine: "Sacré-Coeur 3, Villa 12",
      landmark: "Near the mosque",
      instructions: "",
    });
  });

  it("omits the delivery address entirely for a digital-only order with none on file", () => {
    const digitalOrder: ShopOrderReceiptRow = {
      ...baseOrder,
      delivery_city: null,
      delivery_address_line: null,
      delivery_recipient_name: null,
      delivery_phone: null,
      delivery_country_code: null,
      delivery_landmark: null,
      delivery_instructions: null,
    };
    expect(buildShopReceipt(digitalOrder, [], "Kebu Shop demo").deliveryAddress).toBeNull();
  });

  it("is not paid yet — paidAt is null even though the row has an updated_at", () => {
    const unpaid: ShopOrderReceiptRow = { ...baseOrder, payment_status: "unpaid" };
    expect(buildShopReceipt(unpaid, [], "Kebu Shop demo").paidAt).toBeNull();
  });
});

function admin(opts: {
  order?: Partial<ShopOrderReceiptRow> & { receipt_emailed_at?: string | null };
  orderMissing?: boolean;
  items?: unknown[];
  projectTitle?: string | null;
}) {
  const updateSpy = vi.fn().mockReturnThis();
  const isSpy = vi.fn(async () => ({ error: null }));
  const order = opts.orderMissing ? null : { ...baseOrder, receipt_emailed_at: null, ...opts.order };
  const from = vi.fn((table: string) => {
    if (table === "shop_orders") {
      return {
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: order, error: null }) }) }),
        update: (patch: unknown) => {
          updateSpy(patch);
          return { eq: () => ({ is: isSpy }) };
        },
      };
    }
    if (table === "shop_order_items") {
      return { select: () => ({ eq: () => ({ order: async () => ({ data: opts.items ?? [] }) }) }) };
    }
    if (table === "projects") {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { title: opts.projectTitle ?? "Kebu Shop" } }) }) }) };
    }
    throw new Error(`Unexpected table ${table}`);
  });
  return { client: { from } as never, updateSpy, isSpy };
}

describe("sendShopOrderReceiptEmail (idempotent, real Resend sender, never throws)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.RESEND_FROM_EMAIL = "orders@kebu.africa";
  });

  it("sends a real receipt email and marks receipt_emailed_at exactly once", async () => {
    sendCampaignEmail.mockResolvedValue(true);
    const { client, updateSpy, isSpy } = admin({});
    const result = await sendShopOrderReceiptEmail(client, "order-1");
    expect(result).toEqual({ sent: true });
    expect(sendCampaignEmail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "buyer@example.test", idempotencyKey: "shop-receipt-order-1" }),
    );
    expect(updateSpy).toHaveBeenCalledWith({ receipt_emailed_at: expect.any(String) });
    expect(isSpy).toHaveBeenCalledWith("receipt_emailed_at", null);
  });

  it("is a silent no-op — not a resend — when receipt_emailed_at is already set", async () => {
    const { client } = admin({ order: { receipt_emailed_at: "2026-12-10T10:06:00.000Z" } });
    const result = await sendShopOrderReceiptEmail(client, "order-1");
    expect(result).toEqual({ sent: false, reason: "already_sent" });
    expect(sendCampaignEmail).not.toHaveBeenCalled();
  });

  it("does not email an unpaid order — a receipt proves payment", async () => {
    const { client } = admin({ order: { payment_status: "unpaid" } });
    const result = await sendShopOrderReceiptEmail(client, "order-1");
    expect(result).toEqual({ sent: false, reason: "not_paid" });
    expect(sendCampaignEmail).not.toHaveBeenCalled();
  });

  it("does not email when the order has no email on file (phone-only checkout)", async () => {
    const { client } = admin({ order: { customer_email: null } });
    const result = await sendShopOrderReceiptEmail(client, "order-1");
    expect(result).toEqual({ sent: false, reason: "no_email" });
    expect(sendCampaignEmail).not.toHaveBeenCalled();
  });

  it("is an honest no-op, not a fake success, when RESEND_API_KEY / the provider is unavailable", async () => {
    sendCampaignEmail.mockResolvedValue(false);
    const { client, updateSpy } = admin({});
    const result = await sendShopOrderReceiptEmail(client, "order-1");
    expect(result).toEqual({ sent: false, reason: "email_unavailable" });
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it("never throws — a missing order is a silent no-op so a webhook response is never blocked", async () => {
    const { client } = admin({ orderMissing: true });
    await expect(sendShopOrderReceiptEmail(client, "order-404")).resolves.toEqual({
      sent: false,
      reason: "order_not_found",
    });
  });

  it("a duplicate webhook delivery (same order, called twice) emails exactly once", async () => {
    sendCampaignEmail.mockResolvedValue(true);
    const first = admin({});
    expect(await sendShopOrderReceiptEmail(first.client, "order-1")).toEqual({ sent: true });
    // Simulate the webhook firing again after the first call already marked
    // receipt_emailed_at — a fresh admin() call stands in for the second,
    // independent request reading the now-updated row.
    const replay = admin({ order: { receipt_emailed_at: new Date().toISOString() } });
    expect(await sendShopOrderReceiptEmail(replay.client, "order-1")).toEqual({ sent: false, reason: "already_sent" });
    expect(sendCampaignEmail).toHaveBeenCalledTimes(1);
  });
});
