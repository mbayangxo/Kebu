import { describe, expect, it } from "vitest";
import {
  deliveryAddressSchema,
  formatDeliveryAddressLines,
  readStoredDeliveryAddress,
  deliveryAddressForStorage,
  requiresDeliveryAddress,
  sameDeliveryAddress,
  toDispatchPayload,
} from "@/lib/shop/delivery-address";
import { resolveCheckoutDelivery } from "@/lib/shop/checkout-fulfilment";
import { shopOrderInputSchema } from "@/lib/shop/create-order";
import { shopCartCheckoutSchema } from "@/lib/shop/cart-order";
import type { SupabaseClient } from "@supabase/supabase-js";

const dakar = { phone: "+221 77 000 00 00", countryCode: "sn", city: " Dakar ", area: "Sacré-Cœur 3", landmark: "Behind the Total station" };

describe("Africa-first delivery address", () => {
  it("accepts a landmark address with no street, normalising whitespace and country", () => {
    const a = deliveryAddressSchema.parse(dakar);
    expect(a).toMatchObject({ countryCode: "SN", city: "Dakar", area: "Sacré-Cœur 3" });
    expect(a.street).toBeUndefined();
  });

  it("needs a landmark or a street, a neighbourhood, a city and a phone", () => {
    expect(deliveryAddressSchema.safeParse({ ...dakar, landmark: "" }).success).toBe(false);
    expect(deliveryAddressSchema.safeParse({ ...dakar, landmark: "", street: "Rue 10" }).success).toBe(true);
    expect(deliveryAddressSchema.safeParse({ ...dakar, area: "" }).success).toBe(false);
    expect(deliveryAddressSchema.safeParse({ ...dakar, phone: "123" }).success).toBe(false);
    expect(deliveryAddressSchema.safeParse({ ...dakar, lat: 14.7 }).success).toBe(false);
    expect(deliveryAddressSchema.safeParse({ ...dakar, plusCode: "QCJ2+V2 Dakar" }).success).toBe(true);
    expect(deliveryAddressSchema.safeParse({ ...dakar, plusCode: "not a code" }).success).toBe(false);
    expect(deliveryAddressSchema.safeParse({ ...dakar, extra: "x" }).success).toBe(false);
  });

  it("formats lines for a rider and round-trips the stored snapshot", () => {
    const a = deliveryAddressSchema.parse({ ...dakar, instructions: "Call at the pharmacy", building: "Blue gate, 2nd floor" });
    expect(formatDeliveryAddressLines(a)).toEqual([
      "+221 77 000 00 00", "Blue gate, 2nd floor", "Sacré-Cœur 3", "Landmark: Behind the Total station", "Dakar", "Senegal",
      "Instructions: Call at the pharmacy",
    ]);
    const stored = deliveryAddressForStorage(a);
    expect(stored.v).toBe(1);
    expect(readStoredDeliveryAddress(stored)).toEqual(a);
    expect(readStoredDeliveryAddress({ v: 1, city: "x" })).toBeNull();
    expect(sameDeliveryAddress(a, deliveryAddressSchema.parse({ ...dakar, city: "DAKAR", building: "blue gate, 2nd floor" }))).toBe(true);
  });

  it("produces a provider-neutral dispatch payload for a future delivery network", () => {
    const p = toDispatchPayload(deliveryAddressSchema.parse({ ...dakar, lat: 14.71, lng: -17.46 }), { orderNumber: "K-12", customerName: "Awa" });
    expect(p).toMatchObject({ schema: "kebu.delivery_address.v1", reference: "K-12", contact: { name: "Awa" }, location: { coordinates: { lat: 14.71, lng: -17.46 } } });
  });

  it("only asks for an address when physical goods travel", () => {
    expect(requiresDeliveryAddress({ lines: [{ isDigital: true }] })).toBe(false);
    expect(requiresDeliveryAddress({ lines: [{ isDigital: true }, { isDigital: false }] })).toBe(true);
    expect(requiresDeliveryAddress({ lines: [{ isDigital: false }], orderType: "pickup" })).toBe(false);
    expect(requiresDeliveryAddress({ lines: [{ isDigital: false }], orderType: "dine_in" })).toBe(false);
    expect(requiresDeliveryAddress({ lines: [{ isDigital: false }], orderType: "delivery" })).toBe(true);
  });

  it("is accepted by both checkout schemas and optional for old clients", () => {
    const base = { attemptId: crypto.randomUUID(), productId: crypto.randomUUID(), customerName: "Awa", customerPhone: "770000000" };
    expect(shopOrderInputSchema.parse(base)).not.toHaveProperty("deliveryAddress");
    expect(shopOrderInputSchema.parse({ ...base, deliveryAddress: dakar, saveDeliveryAddress: true }).deliveryAddress?.countryCode).toBe("SN");
    const cart = { items: [{ productId: crypto.randomUUID(), quantity: 1 }], customerName: "Awa", customerPhone: "770000000" };
    expect(shopCartCheckoutSchema.safeParse({ ...cart, deliveryAddress: { ...dakar, area: "" } }).success).toBe(false);
  });
});

function fakeAdmin(rows: { id: string; is_digital?: boolean }[] | null, error: { message: string } | null = null) {
  const chain = { select: () => chain, eq: () => chain, in: async () => ({ data: rows, error }) };
  return { from: () => chain } as unknown as SupabaseClient;
}

describe("server-side checkout delivery decision", () => {
  const physical = "11111111-1111-4111-8111-111111111111", ebook = "22222222-2222-4222-8222-222222222222";
  const address = deliveryAddressSchema.parse(dakar);

  it("refuses a physical order with no address, with a code the UI understands", async () => {
    const r = await resolveCheckoutDelivery({ admin: fakeAdmin([{ id: physical, is_digital: false }]), projectId: "p", productIds: [physical] });
    expect(r).toMatchObject({ ok: false, status: 400, body: { code: "delivery_address_required" } });
  });

  it("stores nothing for digital-only or pickup orders, even if an address was sent", async () => {
    const digital = await resolveCheckoutDelivery({ admin: fakeAdmin([{ id: ebook, is_digital: true }]), projectId: "p", productIds: [ebook], deliveryAddress: address });
    expect(digital).toEqual({ ok: true, required: false, snapshot: null });
    const pickup = await resolveCheckoutDelivery({ admin: fakeAdmin([{ id: physical, is_digital: false }]), projectId: "p", productIds: [physical], orderType: "pickup", deliveryAddress: address });
    expect(pickup).toEqual({ ok: true, required: false, snapshot: null });
  });

  it("stores the snapshot for a mixed cart, and treats an unknown schema as physical", async () => {
    const mixed = await resolveCheckoutDelivery({
      admin: fakeAdmin([{ id: ebook, is_digital: true }, { id: physical, is_digital: false }]), projectId: "p", productIds: [ebook, physical], deliveryAddress: address,
    });
    expect(mixed).toMatchObject({ ok: true, required: true, snapshot: { v: 1, area: "Sacré-Cœur 3" } });
    const noColumn = await resolveCheckoutDelivery({ admin: fakeAdmin(null, { message: "column is_digital does not exist" }), projectId: "p", productIds: [ebook] });
    expect(noColumn.ok).toBe(false);
  });
});
