/**
 * Checkout delivery address + merchant receipt in Chrome, via the dev-only
 * checkout fixture. API routes are stubbed here (the fixture has no DB); the
 * server rules are covered by tests/shop/delivery-address*.test.ts and the
 * receipt route by tests/shop/order-receipt.test.ts. Receipt HTML/PDF below
 * are the real renderers, not hand-written stand-ins.
 */
import { test, expect, type Page, type Route } from "playwright/test";
import { buildReceipt, receiptHtml, receiptPdf } from "../../lib/shop/order-receipt";
import { deliveryAddressForStorage, deliveryAddressSchema } from "../../lib/shop/delivery-address";

const BASE_URL = process.env.KEBU_E2E_BASE_URL ?? "http://localhost:3000";
const FIXTURE = `${BASE_URL}/create/demo/checkout-fixture`;
const IDS = {
  physical: "11111111-1111-4111-8111-111111111111",
  ebook: "22222222-2222-4222-8222-222222222222",
  meal: "33333333-3333-4333-8333-333333333333",
  project: "44444444-4444-4444-8444-444444444444",
  business: "55555555-5555-4555-8555-555555555555",
};
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 820, height: 1180 },
  { name: "phone", width: 390, height: 844 },
];
const SHOTS = process.env.KEBU_E2E_SHOTS;

async function served() {
  try {
    const res = await fetch(FIXTURE, { signal: AbortSignal.timeout(8000), redirect: "manual" });
    return res.status === 200 && (await res.text()).includes('data-fixture="checkout"');
  } catch {
    return false;
  }
}

const savedAddress = deliveryAddressSchema.parse({
  phone: "+221 77 222 22 22", countryCode: "SN", city: "Dakar", area: "Ouakam", landmark: "Near the Mosquée de la Divinité",
});
const storedOrder = {
  id: "66666666-6666-4666-8666-666666666666", order_number: "SHOP-0042", product_name: "2 items (cart)", price_label: "3 000 XOF", quantity: 3,
  customer_name: "Awa Diop", customer_phone: "+221770000000", customer_email: "awa@example.test", customer_note: "",
  payment_preference: "whatsapp", payment_status: "unpaid", amount_xof: 8000, amount_xof_before_discount: 8000, status: "pending",
  channel: "web", created_at: "2026-12-17T10:30:00.000Z", delivery_address: deliveryAddressForStorage(savedAddress),
  items: [
    { product_name: "Shea butter", price_label: "3 000 XOF", quantity: 2 },
    { product_name: "Wolof cookbook", price_label: "2 000 XOF", quantity: 1 },
  ],
};
const posOrder = {
  ...storedOrder, id: "77777777-7777-4777-8777-777777777777", order_number: "POS-0007", channel: "pos", delivery_address: null,
  customer_email: null, payment_preference: "cod", payment_provider: "cash", payment_status: "paid", items: [{ product_name: "Bissap", price_label: "500 XOF", quantity: 1 }],
};

type Captured = { orders: Record<string, unknown>[]; carts: Record<string, unknown>[]; pos: Record<string, unknown>[]; resends: number };

async function stub(page: Page, opts: { signedIn?: boolean } = {}): Promise<Captured> {
  const captured: Captured = { orders: [], carts: [], pos: [], resends: 0 };
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await page.route("**/api/public/sites/fixture-shop/checkout/fulfilment**", (r) => json(r, { digital: [IDS.ebook] }));
  await page.route("**/api/public/sites/fixture-shop/shipping-options", (r) => json(r, { options: [] }));
  await page.route("**/api/public/sites/fixture-shop/cart/**", async (r) => {
    if (r.request().url().endsWith("/cart/checkout")) {
      captured.carts.push(r.request().postDataJSON());
      return json(r, { orderId: "o-cart", orderNumber: "SHOP-0043", message: "Order SHOP-0043 saved." });
    }
    return json(r, { ok: true });
  });
  await page.route("**/api/public/sites/fixture-shop/orders", async (r) => {
    captured.orders.push(r.request().postDataJSON());
    return json(r, { orderId: "o-1", message: "Order saved." });
  });
  await page.route("**/api/public/sites/fixture-shop/shipping-quote**", (r) => json(r, { quote: null }));
  await page.route("**/api/me/delivery-addresses", (r) =>
    opts.signedIn
      ? json(r, { addresses: [{ id: "a1", label: "Home", address: savedAddress, isDefault: true, updatedAt: "2026-12-01T00:00:00Z" }] })
      : json(r, { error: "Sign in" }, 401));
  await page.route(`**/api/projects/${IDS.project}/orders`, (r) =>
    json(r, { orders: [storedOrder, posOrder], carriers: [], deliveryTrackingAvailable: false, digitalOrderingAvailable: false }));
  await page.route(`**/api/projects/${IDS.project}/orders/*/receipt**`, async (r) => {
    const req = r.request();
    const order = req.url().includes(posOrder.id) ? posOrder : storedOrder;
    if (req.method() === "POST") {
      captured.resends += 1;
      return json(r, { sent: true, to: order.customer_email });
    }
    const receipt = buildReceipt(order, order.items, "LATJOR");
    if (req.url().includes("format=pdf")) {
      return r.fulfill({ status: 200, contentType: "application/pdf", headers: { "Content-Disposition": 'attachment; filename="receipt-SHOP-0042.pdf"' }, body: Buffer.from(await receiptPdf(receipt)) });
    }
    return r.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: receiptHtml(receipt) });
  });
  await page.route(`**/api/pos/${IDS.business}/catalog`, (r) =>
    json(r, { products: [{ id: IDS.physical, name: "Bissap", priceLabel: "500 XOF", priceXof: 500, upc: null, sku: null, stockQty: null, trackStock: false, hasVariants: false }] }));
  await page.route(`**/api/pos/${IDS.business}/checkout`, async (r) => {
    captured.pos.push(r.request().postDataJSON());
    return json(r, { ok: true, orderNumber: "POS-0008", amountXof: 500, paymentMethod: "cash" });
  });
  return captured;
}

async function open(page: Page, signedIn = false) {
  const captured = await stub(page, { signedIn });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource|fonts\.g|net::ERR/.test(m.text())) errors.push(m.text());
  });
  await page.goto(FIXTURE, { waitUntil: "networkidle" });
  return { captured, errors };
}

const shot = async (page: Page, name: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
};

test.describe("checkout delivery address and receipts", () => {
  test.beforeAll(async () => {
    if (!(await served())) test.skip(true, `checkout fixture not served at ${BASE_URL}`);
  });

  for (const v of VIEWPORTS) {
    test(`physical buy-now asks for an Africa-first address; digital does not (${v.name})`, async ({ page }) => {
      await page.setViewportSize({ width: v.width, height: v.height });
      const { captured, errors } = await open(page);

      const physical = page.getByTestId("buy-physical");
      await physical.getByRole("button", { name: "Place order" }).click();
      const address = physical.getByRole("group", { name: "Delivery address" });
      await expect(address).toBeVisible();
      await expect(address).toContainText("No account needed");
      await physical.getByPlaceholder("Your name").fill("Awa Diop");
      await physical.getByPlaceholder("WhatsApp / phone (for delivery texts)").fill("+221770000000");
      await physical.getByRole("button", { name: /Save order/ }).click();
      // The browser's own required-field check stops the submit first.
      expect(await address.getByLabel("City or town").evaluate((el) => (el as HTMLInputElement).validity.valueMissing)).toBe(true);
      expect(captured.orders).toHaveLength(0);

      await address.getByLabel("City or town").fill("Dakar");
      await address.getByLabel("Neighbourhood or quartier").fill("Sacré-Cœur 3");
      await physical.getByRole("button", { name: /Save order/ }).click();
      await expect(physical.getByText("Add a landmark or a street so the rider can find you.")).toBeVisible();
      await address.getByLabel("Landmark").fill("Behind the Total station, blue gate");
      await address.getByLabel("Delivery instructions (optional)").fill("Call at the pharmacy");
      await address.scrollIntoViewIfNeeded();
      await shot(page, `${v.name}-physical-address`);
      await physical.getByRole("button", { name: /Save order/ }).click();
      await expect(physical.getByText("Order placed!")).toBeVisible();
      expect(captured.orders[0]).toMatchObject({
        productId: IDS.physical,
        deliveryAddress: { countryCode: "SN", city: "Dakar", area: "Sacré-Cœur 3", landmark: "Behind the Total station, blue gate", phone: "+221770000000" },
      });

      const digital = page.getByTestId("buy-digital");
      const hint = page.waitForResponse((r) => r.url().includes(`checkout/fulfilment?products=${IDS.ebook}`));
      await digital.getByRole("button", { name: "Place order" }).click();
      await expect(digital.getByPlaceholder("Your name")).toBeVisible();
      await hint;
      await expect(digital.getByRole("group", { name: "Delivery address" })).toHaveCount(0);
      await digital.getByPlaceholder("Your name").fill("Moussa");
      await digital.getByPlaceholder("WhatsApp / phone (for delivery texts)").fill("+221771111111");
      await digital.getByRole("button", { name: /Save order/ }).click();
      await expect(digital.getByText("Order placed!")).toBeVisible();
      expect(captured.orders[1]).not.toHaveProperty("deliveryAddress");
      expect(errors).toEqual([]);
    });
  }

  test("pickup hides the address; delivery shows it (restaurant)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    const meal = page.getByTestId("buy-meal");
    await meal.getByRole("button", { name: "Place order" }).click();
    await expect(meal.getByRole("group", { name: "Delivery address" })).toBeVisible();
    await meal.getByText("Pickup", { exact: true }).click();
    await expect(meal.getByRole("group", { name: "Delivery address" })).toHaveCount(0);
    await meal.getByText("Delivery", { exact: true }).click();
    await expect(meal.getByRole("group", { name: "Delivery address" })).toBeVisible();
  });

  test("signed-in customer picks a saved address and can add a new one", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const { captured } = await open(page, true);
    const physical = page.getByTestId("buy-physical");
    await physical.getByRole("button", { name: "Place order" }).click();
    const address = physical.getByRole("group", { name: "Delivery address" });
    await expect(address.getByLabel("Saved addresses")).toHaveValue("a1");
    await expect(address.getByLabel("Neighbourhood or quartier")).toHaveValue("Ouakam");
    await expect(address.getByText("Save this address to my Kebu account")).toHaveCount(0);
    await shot(page, "tablet-saved-address");
    await physical.getByPlaceholder("Your name").fill("Awa Diop");
    await physical.getByPlaceholder("WhatsApp / phone (for delivery texts)").fill("+221770000000");
    await physical.getByRole("button", { name: /Save order/ }).click();
    await expect(physical.getByText("Order placed!")).toBeVisible();
    expect(captured.orders[0]).toMatchObject({ deliveryAddress: { area: "Ouakam", phone: "+221 77 222 22 22" } });

    await page.reload({ waitUntil: "networkidle" });
    await physical.getByRole("button", { name: "Place order" }).click();
    await address.getByLabel("Saved addresses").selectOption("new");
    await expect(address.getByLabel("Neighbourhood or quartier")).toHaveValue("");
    await expect(address.getByText("Save this address to my Kebu account")).toBeVisible();
  });

  for (const v of VIEWPORTS) {
    test(`mixed cart asks for one address for its physical part (${v.name})`, async ({ page }) => {
      await page.setViewportSize({ width: v.width, height: v.height });
      await page.addInitScript((ids) => {
        localStorage.setItem("kebu_shop_cart_v1_fixture-shop", JSON.stringify([
          { productId: ids.physical, productName: "Shea butter", priceLabel: "3 000 XOF", quantity: 2 },
          { productId: ids.ebook, productName: "Wolof cookbook", priceLabel: "2 000 XOF", quantity: 1 },
        ]));
      }, IDS);
      const { captured, errors } = await open(page);
      await page.getByRole("button", { name: /Open cart \(3 items\)/ }).click();
      const cart = page.getByRole("dialog", { name: "Shopping cart" });
      const address = cart.getByRole("group", { name: "Delivery address" });
      await expect(address).toBeVisible();
      await cart.getByPlaceholder("Your name").fill("Awa Diop");
      await cart.getByPlaceholder("WhatsApp / phone (for delivery texts)").fill("+221770000000");
      await address.getByLabel("City or town").fill("Thiès");
      await address.getByLabel("Neighbourhood or quartier").fill("Randoulène");
      await address.getByLabel("Street (optional)").fill("Avenue Lamine Guèye");
      await address.scrollIntoViewIfNeeded();
      await shot(page, `${v.name}-mixed-cart`);
      await cart.getByRole("button", { name: "Place cart order" }).click();
      await expect.poll(() => captured.carts.length).toBe(1);
      expect(captured.carts[0]).toMatchObject({ deliveryAddress: { city: "Thiès", area: "Randoulène", street: "Avenue Lamine Guèye" } });
      expect(errors).toEqual([]);
    });
  }

  for (const v of VIEWPORTS) {
    test(`merchant sees the address and can view, print, download and resend the receipt (${v.name})`, async ({ page }) => {
      await page.setViewportSize({ width: v.width, height: v.height });
      const { captured, errors } = await open(page);
      const orders = page.getByTestId("orders");
      await orders.getByRole("button", { name: "All" }).click().catch(() => undefined);
      const delivery = orders.getByTestId("order-delivery-address").first();
      await expect(delivery).toContainText("Landmark: Near the Mosquée de la Divinité");

      await orders.getByRole("button", { name: "Receipt" }).first().click();
      const dialog = page.getByRole("dialog", { name: "Receipt for order SHOP-0042" });
      await expect(dialog).toBeVisible();
      const frame = page.frameLocator('iframe[title="Receipt SHOP-0042"]');
      await expect(frame.getByText("Deliver to")).toBeVisible();
      await expect(frame.getByText("8 000 XOF").first()).toBeVisible();
      await shot(page, `${v.name}-receipt`);

      const pdfLink = dialog.getByRole("link", { name: "Download PDF" });
      await expect(pdfLink).toHaveAttribute("download", "receipt-SHOP-0042.pdf");
      const pdf = await pdfLink.evaluate(async (a) => {
        const res = await fetch((a as HTMLAnchorElement).href);
        const head = new TextDecoder().decode((await res.arrayBuffer()).slice(0, 5));
        return { type: res.headers.get("content-type"), head };
      });
      expect(pdf).toEqual({ type: "application/pdf", head: "%PDF-" });

      await page.evaluate(() => {
        const f = document.querySelector<HTMLIFrameElement>('iframe[title="Receipt SHOP-0042"]');
        (window as unknown as { printed: number }).printed = 0;
        if (f?.contentWindow) f.contentWindow.print = () => { (window as unknown as { printed: number }).printed += 1; };
      });
      await dialog.getByRole("button", { name: "Print" }).click();
      expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);

      await dialog.getByRole("button", { name: "Resend" }).click();
      await expect(dialog.getByRole("status")).toHaveText("Receipt sent to awa@example.test.");
      expect(captured.resends).toBe(1);
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();

      // POS sale: in-store receipt, no address, no email so resend is disabled.
      await orders.getByRole("button", { name: "Receipt" }).nth(1).click();
      const pos = page.getByRole("dialog", { name: "Receipt for order POS-0007" });
      const posFrame = page.frameLocator('iframe[title="Receipt POS-0007"]');
      await expect(posFrame.getByText("In store", { exact: true })).toBeVisible();
      await expect(posFrame.getByText("Cash (in store)")).toBeVisible();
      await expect(posFrame.getByText("Deliver to")).toHaveCount(0);
      await expect(pos.getByRole("button", { name: "Resend" })).toBeDisabled();
      expect(errors).toEqual([]);
    });
  }

  test("POS sale never asks for a delivery address", async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    const { captured } = await open(page);
    const pos = page.getByTestId("pos");
    await pos.getByRole("button", { name: /Bissap/ }).click();
    await expect(pos.getByRole("group", { name: "Delivery address" })).toHaveCount(0);
    await pos.getByRole("button", { name: /cash/i }).first().click();
    await expect(pos.getByText(/Sale POS-0008 complete/)).toBeVisible();
    expect(captured.pos[0]).not.toHaveProperty("deliveryAddress");
    await shot(page, "tablet-pos");
  });
});
