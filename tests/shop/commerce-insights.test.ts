import { describe, expect, it } from "vitest";
import { buildCommerceAnalytics, formatXof } from "@/lib/shop/commerce-insights";

describe("commerce insights pattern engine", () => {
  const base = {
    rangeDays: 30,
    projectId: "00000000-0000-0000-0000-000000000001",
    now: new Date("2026-09-03T12:00:00.000Z"),
  };

  it("returns honest empty-state insight with no orders", () => {
    const summary = buildCommerceAnalytics({
      ...base,
      orders: [],
      drafts: [],
      pageviews: 0,
    });
    expect(summary.orders.total).toBe(0);
    expect(summary.insights.some((i) => i.id === "no_orders")).toBe(true);
    expect(summary.insights.every((i) => i.what && i.why && i.next)).toBe(true);
  });

  it("flags unpaid revenue risk from real payment_status", () => {
    const summary = buildCommerceAnalytics({
      ...base,
      drafts: [],
      orders: [
        {
          id: "1",
          product_name: "Soap",
          quantity: 2,
          payment_status: "awaiting_payment",
          payment_preference: "paypal",
          status: "pending",
          amount_xof: 4000,
          customer_phone: "+221770000001",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          // 30 minutes before `now` — still inside the payment session's TTL,
          // so this is genuinely "pending", not "abandoned" (see the separate
          // abandoned-payment test below for that distinction).
          created_at: "2026-09-03T11:30:00.000Z",
        },
        {
          id: "2",
          product_name: "Soap",
          quantity: 1,
          payment_status: "paid",
          payment_preference: "joko",
          status: "contacted",
          amount_xof: 2000,
          customer_phone: "+221770000002",
          customer_email: null,
          customer_user_id: null,
          discount_code: "WELCOME",
          created_at: "2026-09-02T10:00:00.000Z",
        },
      ],
    });
    expect(summary.orders.paid).toBe(1);
    expect(summary.orders.awaitingPayment).toBe(1);
    expect(summary.orders.revenuePaidXof).toBe(2000);
    expect(summary.orders.revenueAtRiskXof).toBe(4000);
    expect(summary.topProducts[0]?.name).toBe("Soap");
    expect(summary.insights.some((i) => i.id === "unpaid_risk")).toBe(true);
    expect(formatXof(4000)).toContain("4");
  });

  it("splits paid revenue by buyer type without guessing old orders or counting refunds", () => {
    const common = { product_name: "Cream", quantity: 1, payment_status: "paid", payment_preference: null,
      status: "completed", customer_phone: null, customer_email: null, customer_user_id: null, discount_code: null,
      created_at: "2026-09-01T10:00:00.000Z" };
    const result = buildCommerceAnalytics({ ...base, drafts: [], orders: [
      { ...common, id: "a", amount_xof: 900, sales_segment: "b2b" },
      { ...common, id: "b", amount_xof: 400, sales_segment: "b2c" },
      { ...common, id: "c", amount_xof: 300 },
      { ...common, id: "d", amount_xof: 500, sales_segment: "b2b", payment_status: "refunded" },
    ] });
    expect(result.orders.paidBySegmentXof).toEqual({ b2b: 900, b2c: 400, unclassified: 300 });
    expect(result.orders.revenuePaidXof).toBe(1600);
  });

  it("detects abandonment and repeat customers", () => {
    const summary = buildCommerceAnalytics({
      ...base,
      pageviews: 100,
      drafts: [
        {
          id: "d1",
          status: "open",
          last_seen_at: "2026-09-01T00:00:00.000Z",
          customer_email: "a@b.co",
          customer_phone: null,
        },
        {
          id: "d2",
          status: "open",
          last_seen_at: "2026-09-02T00:00:00.000Z",
          customer_email: null,
          customer_phone: "770000003",
        },
      ],
      orders: [
        {
          id: "1",
          product_name: "Oil",
          quantity: 1,
          payment_status: "unpaid",
          payment_preference: "whatsapp",
          status: "pending",
          amount_xof: 1000,
          customer_phone: "221770000099",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-08-20T10:00:00.000Z",
        },
        {
          id: "2",
          product_name: "Oil",
          quantity: 1,
          payment_status: "unpaid",
          payment_preference: "whatsapp",
          status: "pending",
          amount_xof: 1000,
          customer_phone: "221770000099",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-08-25T10:00:00.000Z",
        },
        {
          id: "3",
          product_name: "Oil",
          quantity: 1,
          payment_status: "unpaid",
          payment_preference: "whatsapp",
          status: "pending",
          amount_xof: 1000,
          customer_phone: "221770000088",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-08-28T10:00:00.000Z",
        },
        {
          id: "4",
          product_name: "Oil",
          quantity: 1,
          payment_status: "unpaid",
          payment_preference: "whatsapp",
          status: "pending",
          amount_xof: 1000,
          customer_phone: "221770000077",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-01T10:00:00.000Z",
        },
        {
          id: "5",
          product_name: "Oil",
          quantity: 1,
          payment_status: "unpaid",
          payment_preference: "whatsapp",
          status: "pending",
          amount_xof: 1000,
          customer_phone: "221770000066",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-02T10:00:00.000Z",
        },
      ],
    });
    expect(summary.carts.openAbandoned).toBe(2);
    expect(summary.customers.repeatKeys).toBe(1);
    expect(summary.traffic.orderPerView).toBe(0.05);
    expect(summary.insights.some((i) => i.id === "abandonment")).toBe(true);
    expect(summary.insights.some((i) => i.id === "repeat_buyers")).toBe(true);
    expect(summary.insights.some((i) => i.id === "whatsapp_heavy")).toBe(true);
  });

  // Regression test for the Dec 2026 funnel-correctness fix: a client-side
  // "purchase"/order_submitted beacon must never be able to inflate the paid
  // count, and an order that was redirected to pay and never completed must
  // be counted as abandoned — not silently merged into either "pending" or
  // (the original bug) "purchased".
  it("never lets the client order-creation beacon stand in for verified payment", () => {
    const summary = buildCommerceAnalytics({
      ...base,
      drafts: [],
      orders: [
        {
          id: "o1",
          product_name: "Dress",
          quantity: 1,
          payment_status: "awaiting_payment",
          payment_preference: "joko",
          status: "pending",
          amount_xof: 10000,
          customer_phone: "+221770000010",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-03T09:00:00.000Z",
          // Redirected to JOKO at 09:00, never confirmed — 3 hours ago, well
          // past the 60-minute session TTL.
          updated_at: "2026-09-03T09:00:00.000Z",
        },
      ],
      // A beacon claiming 5 "order_submitted" / old-style purchase events —
      // must have zero effect on orders.paid or revenuePaidXof.
      funnel: { productViews: 50, addToCart: 20, checkoutStart: 5, ordersCreatedClientSide: 5 },
    });
    expect(summary.orders.paid).toBe(0);
    expect(summary.orders.revenuePaidXof).toBe(0);
    expect(summary.orders.abandonedPayment).toBe(1);
    expect(summary.orders.awaitingPayment).toBe(0);
    expect(summary.orders.revenueAbandonedXof).toBe(10000);
    expect(summary.orders.revenueAtRiskXof).toBe(0);
    expect(summary.traffic.funnel?.paidOrders).toBe(0);
    expect(summary.traffic.funnel?.ordersCreatedClientSide).toBe(5);
    expect(summary.insights.some((i) => i.id === "abandoned_payment")).toBe(true);
  });

  it("tracks full and partial refunds separately from unpaid/failed, and nets revenue", () => {
    const summary = buildCommerceAnalytics({
      ...base,
      drafts: [],
      orders: [
        {
          id: "p1",
          product_name: "Bag",
          quantity: 1,
          payment_status: "paid",
          payment_preference: "joko",
          status: "contacted",
          amount_xof: 5000,
          customer_phone: "+221770000020",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-02T10:00:00.000Z",
          // Partially refunded 1000 of 5000 — stays "paid", ledger shows the rest.
          refunded_xof: 1000,
        },
        {
          id: "r1",
          product_name: "Bag",
          quantity: 1,
          payment_status: "refunded",
          payment_preference: "joko",
          status: "contacted",
          amount_xof: 3000,
          customer_phone: "+221770000021",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-02T11:00:00.000Z",
          // Fully refunded — the ledger's cumulative refund reached amount_xof.
          refunded_xof: 3000,
        },
        {
          id: "f1",
          product_name: "Bag",
          quantity: 1,
          payment_status: "failed",
          payment_preference: "paystack",
          status: "pending",
          amount_xof: 2000,
          customer_phone: "+221770000022",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-02T12:00:00.000Z",
        },
      ],
    });
    expect(summary.orders.paid).toBe(1);
    expect(summary.orders.partiallyRefunded).toBe(1);
    expect(summary.orders.refunded).toBe(1);
    expect(summary.orders.failed).toBe(1);
    expect(summary.orders.totalRefundedXof).toBe(4000);
    // Gross = still-paid (5000) + the fully-refunded order's original amount (3000).
    expect(summary.orders.grossRevenueXof).toBe(8000);
    // Net = gross (8000) minus every refunded XOF (4000).
    expect(summary.orders.netRevenueXof).toBe(4000);
    // Failed orders never contribute to gross/net revenue.
    expect(summary.insights.some((i) => i.id === "refunds_recorded")).toBe(true);
  });

  it("computes order-creation and paid-conversion rates as distinct numbers", () => {
    const summary = buildCommerceAnalytics({
      ...base,
      drafts: [],
      pageviews: 200,
      orders: [
        {
          id: "c1",
          product_name: "Hat",
          quantity: 1,
          payment_status: "paid",
          payment_preference: "joko",
          status: "contacted",
          amount_xof: 1000,
          customer_phone: "+221770000030",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-02T10:00:00.000Z",
        },
        {
          id: "c2",
          product_name: "Hat",
          quantity: 1,
          payment_status: "unpaid",
          payment_preference: "whatsapp",
          status: "pending",
          amount_xof: 1000,
          customer_phone: "+221770000031",
          customer_email: null,
          customer_user_id: null,
          discount_code: null,
          created_at: "2026-09-02T11:00:00.000Z",
        },
      ],
      funnel: { productViews: 150, addToCart: 40, checkoutStart: 10 },
    });
    // 2 orders created from 10 checkout starts.
    expect(summary.traffic.funnel?.orderCreationRate).toBe(0.2);
    // Only 1 of those 2 orders is verified-paid — a visibly different number,
    // which is the whole point: creating an order is not getting paid.
    expect(summary.traffic.funnel?.paidConversionRate).toBe(1 / 200);
    expect(summary.traffic.funnel?.orderCreationRate).not.toBe(summary.traffic.funnel?.paidConversionRate);
  });
});
