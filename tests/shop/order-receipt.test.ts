import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { buildReceipt, pdfSafe, receiptFileName, receiptHtml, receiptPdf, receiptText } from "@/lib/shop/order-receipt";
import { deliveryAddressForStorage, deliveryAddressSchema } from "@/lib/shop/delivery-address";

const order = {
  id: "8f1c2d3e-0000-4000-8000-000000000001",
  order_number: "LAT-0042",
  created_at: "2026-12-17T10:30:00.000Z",
  product_name: "2 items (cart)",
  quantity: 3,
  customer_name: "Awa <Diop>",
  customer_phone: "+221770000000",
  customer_email: "awa@example.com",
  payment_preference: "wave",
  payment_status: "unpaid",
  status: "pending",
  amount_xof_before_discount: 12000,
  discount_code: "TERANGA",
  discount_percent: 10,
  shipping_amount_xof: 1500,
  shipping_option_label: "Dakar moto",
  amount_xof: 12300,
  delivery_address: deliveryAddressForStorage(deliveryAddressSchema.parse({
    phone: "+221 77 111 11 11", countryCode: "SN", city: "Dakar", area: "Ouakam", landmark: "Near the Mosquée de la Divinité",
  })),
};
const items = [
  { product_name: "Bissap concentrate", price_label: "3 000 XOF", price_xof: 3000, quantity: 2, line_amount_xof: 6000 },
  { product_name: "Thiouraye ŋ blend", price_label: "6 000 XOF", price_xof: 6000, quantity: 1, line_amount_xof: 6000 },
];

describe("order receipt", () => {
  const r = buildReceipt(order, items, "LATJOR");

  it("states only what the order records", () => {
    expect(r).toMatchObject({
      orderNumber: "LAT-0042", subtotalXof: 12000, totalXof: 12300,
      discount: { code: "TERANGA", percent: 10, amountXof: 1200 },
      shipping: { label: "Dakar moto", amountXof: 1500 },
      payment: { status: "Not paid yet" }, fulfilment: "Delivery",
    });
    expect(r.deliveryLines).toContain("Landmark: Near the Mosquée de la Divinité");
    expect(buildReceipt({ ...order, amount_xof: null }, [], "S").totalXof).toBeNull();
    const pos = buildReceipt({ ...order, channel: "pos", payment_preference: "cod", payment_provider: "cash", payment_status: "paid", delivery_address: null }, items, "S");
    expect(pos).toMatchObject({ fulfilment: "In store", payment: { method: "Cash (in store)", status: "Paid" }, deliveryLines: [] });
  });

  it("renders escaped, script-free printable HTML", () => {
    const html = receiptHtml(r);
    expect(html).toContain("Awa &lt;Diop&gt;");
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("@media print");
    expect(html).toContain("12 300 XOF");
    expect(receiptText(r)).toContain("Deliver to:");
  });

  it("builds a valid PDF and safe file names", async () => {
    const bytes = await receiptPdf(r);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getTitle()).toBe("Receipt LAT-0042 - LATJOR");
    expect(pdfSafe("Thiouraye ŋ → ok")).toBe("Thiouraye ng -> ok");
    expect(receiptFileName({ ...r, orderNumber: "A/B 1" }, "pdf")).toBe("receipt-A-B-1.pdf");
  });

  it("paginates a long order", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({ product_name: `Item ${i}`, quantity: 1, line_amount_xof: 100 }));
    const doc = await PDFDocument.load(await receiptPdf(buildReceipt(order, many, "LATJOR")));
    expect(doc.getPageCount()).toBeGreaterThan(1);
  });
});
