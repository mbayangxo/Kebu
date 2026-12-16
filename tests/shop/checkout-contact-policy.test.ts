import { describe, expect, it } from "vitest";
import {
  checkCheckoutContact,
  checkoutContactRequirements,
  deliveryAddressSchema,
  formatDeliveryAddress,
  fulfillmentKindOf,
} from "@/lib/shop/checkout-contact-policy";

const address = deliveryAddressSchema.parse({ line1: "12 Rue Carnot", city: "Dakar", country: "sn" });

describe("checkout contact rules (owner decision, Dec 16)", () => {
  it("classifies orders from the products in them", () => {
    expect(fulfillmentKindOf([{ isDigital: true }])).toBe("digital");
    expect(fulfillmentKindOf([{ isDigital: false }])).toBe("physical");
    expect(fulfillmentKindOf([{ isDigital: true }, { isDigital: false }])).toBe("mixed");
    // Unknown (older callers) counts as physical — the safe side.
    expect(fulfillmentKindOf([{}])).toBe("physical");
  });

  it("digital-only: email only — no phone, no address", () => {
    expect(checkoutContactRequirements({ kind: "digital" })).toEqual({ phone: false, address: false });
    const r = checkCheckoutContact({ items: [{ isDigital: true }], phone: "", address: null });
    expect(r).toMatchObject({ ok: true, kind: "digital", phone: "", address: null });
  });

  it("physical delivery: phone and address both required", () => {
    expect(checkCheckoutContact({ items: [{ isDigital: false }], phone: "" })).toMatchObject({ ok: false, code: "phone_required" });
    expect(checkCheckoutContact({ items: [{ isDigital: false }], phone: "+221770000000" })).toMatchObject({ ok: false, code: "address_required" });
    expect(checkCheckoutContact({ items: [{ isDigital: false }], phone: "+221770000000", address })).toMatchObject({ ok: true, kind: "physical", address });
  });

  it("physical pickup or dine-in: phone yes, address no (and none is stored)", () => {
    for (const orderType of ["pickup", "dine_in"]) {
      const r = checkCheckoutContact({ items: [{ isDigital: false }], orderType, phone: "+221770000000", address });
      expect(r).toMatchObject({ ok: true, address: null });
    }
  });

  it("mixed cart follows the physical rules", () => {
    const items = [{ isDigital: true }, { isDigital: false }];
    expect(checkCheckoutContact({ items, phone: "" })).toMatchObject({ ok: false, code: "phone_required" });
    expect(checkCheckoutContact({ items, phone: "+221770000000", address })).toMatchObject({ ok: true, kind: "mixed" });
  });

  it("validates and formats addresses", () => {
    expect(address.country).toBe("SN");
    expect(deliveryAddressSchema.safeParse({ line1: "x", city: "Dakar", country: "SN" }).success).toBe(false);
    expect(deliveryAddressSchema.safeParse({ line1: "12 Rue Carnot", city: "Dakar", country: "Senegal" }).success).toBe(false);
    expect(formatDeliveryAddress(address)).toBe("12 Rue Carnot, Dakar, SN");
  });
});
