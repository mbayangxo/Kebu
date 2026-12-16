import { afterEach, describe, expect, it, vi } from "vitest";
import { buildOrderReceipt, receiptBrandingFromSnapshot, type ReceiptOrder } from "@/lib/shop/order-receipt";
import { sendTransactionalEmail, transactionalTransport } from "@/lib/email/transactional";

const order: ReceiptOrder = {
  id: "3d313b40-3d11-49a9-9cb6-a37ef83cf869",
  project_id: "p1",
  order_number: "ORD-1",
  customer_name: "Awa <script>",
  customer_email: "awa@example.test",
  payment_preference: "joko",
  payment_status: "awaiting_payment",
  amount_xof: 12500,
  amount_xof_before_discount: null,
  discount_code: null,
  discount_percent: null,
  shipping_amount_xof: 2500,
  shipping_option_label: "Dakar courier",
  delivery_address: { line1: "12 Rue Carnot", line2: "", city: "Dakar", region: "", postalCode: "", country: "SN", instructions: "" },
  fulfillment_kind: "physical",
  order_type: null,
  product_name: "Tote",
  price_label: "10 000 XOF",
  quantity: 1,
};
const branding = receiptBrandingFromSnapshot(
  { title: "May Shop", theme: { accent: "#E9006B" }, seo: { logoUrl: "javascript:alert(1)" } },
  "Fallback",
  "https://kebu.example",
);

afterEach(() => vi.unstubAllEnvs());

describe("buyer receipts", () => {
  it("order received: shop branding, items, totals, delivery, payment status and tracking", () => {
    const r = buildOrderReceipt({
      kind: "order_received",
      order,
      items: [{ product_name: "Tote", quantity: 1, price_label: "10 000 XOF", line_amount_xof: 10000 }],
      branding,
      trackingUrl: "https://kebu.example/sites/order-thanks?order=x",
    });
    expect(r.subject).toBe("Order received — May Shop order ORD-1");
    expect(r.html).toContain("#E9006B");
    expect(r.html).toContain("Tote × 1");
    expect(r.html).toMatch(/12\s500 XOF/);
    expect(r.html).toContain("Delivery to: 12 Rue Carnot, Dakar, SN");
    expect(r.html).toContain("Waiting for your Joko (Cauris) payment");
    expect(r.html).toContain("Track your order");
    expect(r.text).toContain("Track your order: https://kebu.example/sites/order-thanks?order=x");
  });

  it("payment confirmed wording, and digital items are announced by email", () => {
    const r = buildOrderReceipt({ kind: "payment_confirmed", order: { ...order, fulfillment_kind: "mixed" }, items: [], branding, trackingUrl: null });
    expect(r.subject).toBe("Payment confirmed — May Shop order ORD-1");
    expect(r.html).toContain("Your payment by Joko (Cauris) is confirmed.");
    expect(r.html).toContain("download link is sent to this email");
  });

  it("escapes buyer input and refuses unsafe logo URLs", () => {
    const r = buildOrderReceipt({ kind: "order_received", order, items: [], branding, trackingUrl: null });
    expect(r.html).not.toContain("<script>");
    expect(r.html).toContain("Awa &lt;script&gt;");
    expect(branding.logoUrl).toBeNull();
  });
});

describe("transactional outbox", () => {
  function admin(insertError: { code?: string; message: string } | null) {
    const update = vi.fn(() => ({ eq: vi.fn(async () => ({ error: null })) }));
    const insert = vi.fn(() => ({
      select: () => ({ maybeSingle: async () => ({ data: insertError ? null : { id: "row-1" }, error: insertError }) }),
    }));
    return { from: vi.fn(() => ({ insert, update })), insert, update };
  }
  const email = { kind: "order_received" as const, dedupeKey: "receipt:order_received:o1", to: "a@b.test", subject: "s", html: "<p>h</p>", text: "h" };

  it("defaults to the test transport: captured in the outbox, nothing sent", async () => {
    vi.stubEnv("EMAIL_TRANSPORT", "");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const a = admin(null);
    expect(transactionalTransport()).toBe("test");
    expect(await sendTransactionalEmail(a as never, email)).toMatchObject({ ok: true, status: "captured", duplicate: false });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it("is exactly-once: a second call with the same key is a no-op", async () => {
    const a = admin({ code: "23505", message: "duplicate key" });
    expect(await sendTransactionalEmail(a as never, email)).toEqual({ ok: true, duplicate: true });
  });

  it("only uses Resend when explicitly configured", () => {
    vi.stubEnv("EMAIL_TRANSPORT", "resend");
    vi.stubEnv("RESEND_API_KEY", "");
    expect(transactionalTransport()).toBe("test");
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("RECEIPT_FROM_EMAIL", "receipts@kebu.example");
    expect(transactionalTransport()).toBe("resend");
  });
});
