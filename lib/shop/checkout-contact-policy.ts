import { z } from "zod";

/**
 * What a buyer must give at checkout (owner decision, Dec 16 2026):
 *
 * | Order                          | Email | Phone | Delivery address |
 * |--------------------------------|-------|-------|------------------|
 * | Digital only                   |  yes  |  no   |        no        |
 * | Physical, delivered            |  yes  |  yes  |       yes        |
 * | Physical, pickup or dine-in    |  yes  |  yes  |        no        |
 * | Mixed (physical + digital)     |  same as physical; digital items go by email |
 *
 * Email is always required (receipt) and is enforced by checkout-email-policy.
 * Which products are digital is read server-side from project_products.is_digital,
 * never trusted from the browser.
 */

export type FulfillmentKind = "physical" | "digital" | "mixed";

export const deliveryAddressSchema = z.object({
  line1: z.string().trim().min(3).max(160),
  line2: z.string().trim().max(160).optional().default(""),
  city: z.string().trim().min(1).max(80),
  region: z.string().trim().max(80).optional().default(""),
  postalCode: z.string().trim().max(20).optional().default(""),
  country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "Use a 2-letter country code (e.g. SN)."),
  instructions: z.string().trim().max(300).optional().default(""),
});
export type DeliveryAddress = z.infer<typeof deliveryAddressSchema>;

/** Optional at parse time; the policy below decides whether it is required. */
export const optionalDeliveryAddressSchema = z.preprocess(
  (v) => (v && typeof v === "object" && Object.values(v).every((x) => typeof x !== "string" || !x.trim()) ? undefined : v),
  deliveryAddressSchema.optional(),
);

/** Phone is optional at parse time (digital orders); 8–24 chars when given. */
export const optionalCustomerPhoneSchema = z.preprocess(
  (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
  z.string().trim().min(8).max(24).optional(),
);

export function fulfillmentKindOf(items: { isDigital?: boolean }[]): FulfillmentKind {
  const digital = items.filter((i) => i.isDigital).length;
  if (digital === 0) return "physical";
  if (digital === items.length) return "digital";
  return "mixed";
}

export function checkoutContactRequirements(opts: {
  kind: FulfillmentKind;
  orderType?: string | null;
}): { phone: boolean; address: boolean } {
  if (opts.kind === "digital") return { phone: false, address: false };
  const inPerson = opts.orderType === "pickup" || opts.orderType === "dine_in";
  return { phone: true, address: !inPerson };
}

export type ContactCheck =
  | { ok: true; kind: FulfillmentKind; phone: string; address: DeliveryAddress | null }
  | { ok: false; status: 400; code: "phone_required" | "address_required"; error: string };

export function checkCheckoutContact(opts: {
  items: { isDigital?: boolean }[];
  orderType?: string | null;
  phone?: string | null;
  address?: DeliveryAddress | null;
}): ContactCheck {
  const kind = fulfillmentKindOf(opts.items);
  const need = checkoutContactRequirements({ kind, orderType: opts.orderType });
  const phone = opts.phone?.trim() ?? "";
  if (need.phone && phone.length < 8) {
    return { ok: false, status: 400, code: "phone_required", error: "Add a phone number so the shop can reach you about delivery." };
  }
  if (need.address && !opts.address) {
    return { ok: false, status: 400, code: "address_required", error: "Add a delivery address for the items being shipped." };
  }
  return { ok: true, kind, phone, address: need.address ? opts.address ?? null : null };
}

/** One-line address for messages, notes and receipts. */
export function formatDeliveryAddress(a: DeliveryAddress | null | undefined): string {
  if (!a) return "";
  return [a.line1, a.line2, [a.postalCode, a.city].filter(Boolean).join(" "), a.region, a.country]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(", ");
}
