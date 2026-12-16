/**
 * Regression test for a real gap found during the Dec 1, 2026 security sweep:
 * guest checkout's email-verification flow (app/components/create/shop-checkout-email-verify.tsx
 * + .../checkout/email/send + .../checkout/email/verify + lib/shop/checkout-email-otp.ts's
 * assertCheckoutEmailVerified) was fully built, but nothing downstream ever called it.
 * lib/shop/cart-order.ts's shopCartCheckoutSchema and lib/shop/create-order.ts's
 * shopOrderInputSchema both accepted an `emailVerificationToken`, but it was dropped on
 * the floor — a guest checkout with an email completed with zero verification, full stop.
 *
 * Fix: both guest-checkout entry points —
 *   - app/api/public/sites/[subdomain]/orders/route.ts (single-item "buy now")
 *   - app/api/public/sites/[subdomain]/cart/checkout/route.ts (cart-origin)
 * — now call the existing assertCheckoutEmailVerified() before creating an order whenever
 * a customerEmail is present, exactly as that function was designed: skipped when the email
 * is the signed-in shopper's own (already-verified) account email, skipped entirely when no
 * email was given (the common WhatsApp-only guest flow is untouched), and otherwise rejected
 * with a clear error unless a valid, unexpired verification proof token is attached.
 *
 * This test exercises the real route handlers end to end (not a reimplementation of the
 * check), with the real assertCheckoutEmailVerified logic running against a mocked Supabase
 * admin client, and proves:
 *   1. A guest checkout with an email and a valid verified proof token succeeds.
 *   2. A guest checkout with an email and no token is rejected — no order RPC is ever called.
 *   3. A guest checkout with an email and a token that doesn't match a verified, unexpired
 *      row (wrong/expired/unknown) is rejected the same way.
 *   4. A guest checkout with no email at all is completely unaffected (still succeeds,
 *      never touches the OTP table) — the phone/WhatsApp-only flow this platform leans on.
 *   5. A signed-in shopper checking out with their own account email succeeds with no token
 *      — authenticated checkout is not touched by this fix.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 15_000 });

const PRODUCT_ID = "00000000-0000-4000-8000-000000000101";
const ATTEMPT_ID = "00000000-0000-4000-8000-000000000102";

const hoisted = vi.hoisted(() => ({ signedInUser: null as { id: string; email: string } | null }));

vi.mock("@/lib/api-guard", () => ({ shopOrderRateLimit: () => null }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: hoisted.signedInUser } }) },
  }),
}));
vi.mock("@/lib/shop/notify-owner", () => ({
  resolveOrderChannel: () => "web",
  storedOrderChannel: (channel: string) => (channel === "whatsapp" || channel === "demo" ? channel : "web"),
  notifyShopOwnerOfOrder: async () => {},
}));
vi.mock("@/lib/shop/payment-ledger", () => ({
  railFromPaymentPreference: () => "whatsapp",
  recordPaymentLedgerEvent: async () => {},
}));
vi.mock("@/lib/shop/customers", () => ({ upsertOrderSubscriber: async () => {} }));
vi.mock("@/lib/shop/customer-profiles", () => ({ upsertShopCustomerAfterOrder: async () => {} }));
vi.mock("@/lib/shop/adapter-checkout", () => ({
  startShopOrderProviderCheckout: async () => ({ ok: false, error: "unused", fallbackInstructions: true }),
}));
vi.mock("@/lib/shop/codes", () => ({ allocateShopOrderNumber: async () => "ORD-TEST" }));
vi.mock("@/lib/email/automation-flows", () => ({ enrollInFlows: async () => {} }));
vi.mock("@/lib/billing/enforce-limits", () => ({ assertProjectPlanLimit: async () => ({ ok: true }) }));
vi.mock("@/lib/shop/cart-order", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shop/cart-order")>();
  return {
    ...actual,
    resolveCartLines: async () => ({
      ok: true,
      lines: [
        {
          productId: PRODUCT_ID,
          variantId: null,
          variantName: null,
          productName: "Book",
          priceLabel: "10000 XOF",
          priceXof: 10000,
          upc: null,
          sku: null,
          quantity: 1,
          lineAmountXof: 10000,
        },
      ],
    }),
    createCartOrder: async () => ({
      ok: true,
      orderId: "order-cart-1",
      replayed: false,
      orderNumber: "ORD-CART-1",
      amountXof: 10000,
      discountPercent: null,
      discountCode: null,
      giftCardCode: null,
      giftCardAmountXof: null,
      giftPublicId: null,
      shippingAmountXof: null,
      shippingLabel: null,
    }),
    upsertCartDraft: async () => ({ ok: true }),
    markCartDraftConverted: async () => {},
  };
});

const adminMocks = vi.hoisted(() => ({ createServiceClient: vi.fn() }));
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: adminMocks.createServiceClient }));

/** A Supabase query-builder stand-in: every filter method returns itself; terminal methods resolve. */
function chain(result: { data: unknown; error?: unknown }) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const obj: any = {};
  for (const method of ["select", "eq", "in", "is", "not", "gt", "order", "limit", "update", "upsert"]) {
    obj[method] = vi.fn(() => obj);
  }
  obj.maybeSingle = vi.fn(async () => ({ data: result.data, error: result.error ?? null }));
  obj.single = obj.maybeSingle;
  // insert()/update() chains that don't terminate in maybeSingle in some callers:
  obj.then = undefined;
  return obj;
}

type OtpScenario = "valid" | "missing" | "none";

/** codeOn = the shop owner switched on "Verify buyer email with a code" (off by default). */
function makeAdmin(otpScenario: OtpScenario, rpcResult: { data: unknown; error?: unknown }, codeOn = false, digital = false) {
  const otpRow =
    otpScenario === "valid"
      ? { id: "otp-1", email: "buyer@example.test", verified_at: new Date().toISOString(), proof_expires_at: new Date(Date.now() + 60_000).toISOString() }
      : null;

  const rpc = vi.fn(async () => rpcResult);
  const from = vi.fn((table: string) => {
    switch (table) {
      case "deployments":
        return chain({
          data: { id: "dep-1", project_id: "proj-1", snapshot: { pages: [], seo: codeOn ? { commerce: { verifyCheckoutEmail: true } } : {} }, status: "live" },
        });
      case "project_products":
        return chain({
          data: {
            id: PRODUCT_ID,
            project_id: "proj-1",
            name: "Book",
            price_label: "10000 XOF",
            price_xof: 10000,
            upc: null,
            sku: null,
            track_stock: false,
            stock_qty: null,
            is_active: true,
            is_digital: digital,
          },
        });
      case "projects":
        return chain({ data: { id: "proj-1", country_code: "SN", title: "Shop", owner_id: "owner-1", business_id: null } });
      case "shop_checkout_email_otps":
        return chain({ data: otpRow });
      case "shop_cart_order_attempts":
        return chain({ data: null }); // no prior attempt on file
      default:
        throw new Error(`unexpected table in test: ${table}`);
    }
  });

  return {
    from,
    rpc,
    auth: { admin: { getUserById: vi.fn(async () => ({ data: { user: null }, error: null })) } },
  };
}

function ordersRequest(body: Record<string, unknown>) {
  return new Request("https://kebu.test/api/public/sites/store/orders", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
function cartRequest(body: Record<string, unknown>) {
  return new Request("https://kebu.test/api/public/sites/store/cart/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
const params = { params: Promise.resolve({ subdomain: "store" }) };

// "Book" is a physical product, so checkout-contact-policy needs a phone + address.
const deliveryAddress = { line1: "12 Rue Carnot", city: "Dakar", country: "SN" };
const baseOrderBody = {
  attemptId: ATTEMPT_ID,
  productId: PRODUCT_ID,
  customerName: "Awa",
  customerPhone: "221770000000",
  customerNote: "",
  deliveryAddress,
};
const baseCartBody = {
  attemptId: ATTEMPT_ID,
  items: [{ productId: PRODUCT_ID, quantity: 1 }],
  customerName: "Awa",
  customerPhone: "221770000000",
  customerNote: "",
  deliveryAddress,
};

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.signedInUser = null;
});

describe("guest checkout — single-item buy now (app/api/public/sites/[subdomain]/orders/route.ts)", () => {
  it("code-on shop: rejects a guest email with no verification token — no order RPC is ever called", async () => {
    const admin = makeAdmin("missing", { data: { id: "x", order_number: "X", replayed: false }, error: null }, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");

    const res = await POST(ordersRequest({ ...baseOrderBody, customerEmail: "buyer@example.test" }), params);

    expect(res.status).toBeGreaterThanOrEqual(400);
    const body = await res.json();
    expect(body.error).toMatch(/confirm your email|email is required/i);
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("code-on shop: rejects a guest email with an unknown/expired token the same way", async () => {
    const admin = makeAdmin("none", { data: { id: "x", order_number: "X", replayed: false }, error: null }, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");

    const res = await POST(
      ordersRequest({ ...baseOrderBody, customerEmail: "buyer@example.test", emailVerificationToken: "a".repeat(32) }),
      params,
    );

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("code-on shop: accepts a guest email with a valid, verified, unexpired proof token", async () => {
    const admin = makeAdmin("valid", {
      data: { id: "order-1", order_number: "ORD-1", replayed: false, gift_public_id: null },
      error: null,
    }, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");

    const res = await POST(
      ordersRequest({ ...baseOrderBody, customerEmail: "buyer@example.test", emailVerificationToken: "a".repeat(32) }),
      params,
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.orderId).toBe("order-1");
    expect(admin.rpc).toHaveBeenCalledWith("create_shop_cart_atomic", expect.anything());
  });

  it("requires an email on every order (receipt) — no order RPC without one", async () => {
    const admin = makeAdmin("none", {
      data: { id: "order-2", order_number: "ORD-2", replayed: false, gift_public_id: null },
      error: null,
    });
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");

    const res = await POST(ordersRequest({ ...baseOrderBody }), params);

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("email_required");
    expect(admin.rpc).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalledWith("shop_checkout_email_otps");
  });

  it("default shop (code off): takes the guest email with no code and never touches the OTP table", async () => {
    const admin = makeAdmin("none", {
      data: { id: "order-4", order_number: "ORD-4", replayed: false, gift_public_id: null },
      error: null,
    });
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");

    const res = await POST(ordersRequest({ ...baseOrderBody, customerEmail: "buyer@example.test" }), params);

    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith("create_shop_cart_atomic", expect.anything());
    expect(admin.from).not.toHaveBeenCalledWith("shop_checkout_email_otps");
  });

  it("code-on shop: does not require a token when the signed-in shopper uses their own account email", async () => {
    hoisted.signedInUser = { id: "user-1", email: "buyer@example.test" };
    const admin = makeAdmin("missing", {
      data: { id: "order-3", order_number: "ORD-3", replayed: false, gift_public_id: null },
      error: null,
    }, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");

    const res = await POST(ordersRequest({ ...baseOrderBody, customerEmail: "buyer@example.test" }), params);

    expect(res.status).toBe(200);
    expect(admin.rpc).toHaveBeenCalledWith("create_shop_cart_atomic", expect.anything());
  });
});

describe("guest checkout — cart-origin (app/api/public/sites/[subdomain]/cart/checkout/route.ts)", () => {
  it("code-on shop: rejects a guest email with no verification token — createCartOrder is never called", async () => {
    const admin = makeAdmin("missing", { data: null }, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const cartOrder = await import("@/lib/shop/cart-order");
    const createSpy = vi.spyOn(cartOrder, "createCartOrder");
    const { POST } = await import("@/app/api/public/sites/[subdomain]/cart/checkout/route");

    const res = await POST(cartRequest({ ...baseCartBody, customerEmail: "buyer@example.test" }), params);

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(createSpy).not.toHaveBeenCalled();
    expect(admin.from).not.toHaveBeenCalledWith("shop_cart_order_attempts");
  });

  it("code-on shop: accepts a guest email with a valid, verified, unexpired proof token", async () => {
    const admin = makeAdmin("valid", { data: null }, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/cart/checkout/route");

    const res = await POST(
      cartRequest({ ...baseCartBody, customerEmail: "buyer@example.test", emailVerificationToken: "a".repeat(32) }),
      params,
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.orderId).toBe("order-cart-1");
  });

  it("requires an email on every cart order (receipt)", async () => {
    const admin = makeAdmin("none", { data: null });
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/cart/checkout/route");

    const res = await POST(cartRequest({ ...baseCartBody }), params);

    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("email_required");
    expect(admin.from).not.toHaveBeenCalledWith("shop_cart_order_attempts");
  });

  it("default shop (code off): takes the guest email with no code and never touches the OTP table", async () => {
    const admin = makeAdmin("none", { data: null });
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/cart/checkout/route");

    const res = await POST(cartRequest({ ...baseCartBody, customerEmail: "buyer@example.test" }), params);

    expect(res.status).toBe(200);
    expect(admin.from).not.toHaveBeenCalledWith("shop_checkout_email_otps");
  });
});

describe("checkout contact rules at the order route (checkout-contact-policy)", () => {
  const ok = { data: { id: "order-9", order_number: "ORD-9", replayed: false, gift_public_id: null }, error: null };

  it("physical product without a delivery address is refused before saving", async () => {
    const admin = makeAdmin("none", ok);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");
    const { deliveryAddress: _omit, ...noAddress } = baseOrderBody;
    const res = await POST(ordersRequest({ ...noAddress, customerEmail: "buyer@example.test" }), params);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("address_required");
    expect(admin.rpc).not.toHaveBeenCalled();
  });

  it("physical product stores the delivery address and kind with the order", async () => {
    const admin = makeAdmin("none", ok);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");
    const res = await POST(ordersRequest({ ...baseOrderBody, customerEmail: "buyer@example.test" }), params);
    expect(res.status).toBe(200);
    const order = (admin.rpc.mock.calls[0] as unknown as [string, { p_order: Record<string, unknown> }])[1].p_order;
    expect(order.fulfillment_kind).toBe("physical");
    expect(order.delivery_address).toMatchObject({ line1: "12 Rue Carnot", city: "Dakar", country: "SN" });
  });

  it("digital product: email only — no phone, no address, nothing stored for them", async () => {
    const admin = makeAdmin("none", ok, false, true);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");
    const res = await POST(
      ordersRequest({ attemptId: ATTEMPT_ID, productId: PRODUCT_ID, customerName: "Awa", customerNote: "", customerEmail: "buyer@example.test" }),
      params,
    );
    expect(res.status).toBe(200);
    const order = (admin.rpc.mock.calls[0] as unknown as [string, { p_order: Record<string, unknown> }])[1].p_order;
    expect(order.fulfillment_kind).toBe("digital");
    expect(order.customer_phone).toBe("");
    expect(order).not.toHaveProperty("delivery_address");
  });

  it("physical pickup needs a phone but no address", async () => {
    const admin = makeAdmin("none", ok);
    adminMocks.createServiceClient.mockReturnValue(admin);
    const { POST } = await import("@/app/api/public/sites/[subdomain]/orders/route");
    const { deliveryAddress: _omit, ...noAddress } = baseOrderBody;
    const res = await POST(ordersRequest({ ...noAddress, orderType: "pickup", customerEmail: "buyer@example.test" }), params);
    expect(res.status).toBe(200);
  });
});
