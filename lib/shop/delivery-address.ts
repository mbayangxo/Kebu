import { z } from "zod";

/**
 * Delivery address for a physical Shop order. Africa-first shape (see
 * docs/product/KEBU-GLOBAL-ACCESS-PHILOSOPHY.md): a free-text address line
 * carries the real street/landmark description buyers give in practice
 * ("Sacré-Coeur 3, Villa 12, near the mosque"), not a Western postal-code
 * form. Country is collected separately from the informational
 * buyer_country_code shipping-corridor quote input (see
 * lib/shop/cart-order.ts) because that one is a quote input, not necessarily
 * the final delivery destination.
 *
 * All fields optional at the schema level — requiredness depends on whether
 * the order actually contains a physical (non-digital) item, which is only
 * known once the server has resolved the cart/product. See
 * deliveryAddressRequiredError().
 */
export const shopDeliveryAddressSchema = z.object({
  city: z.string().trim().max(80).optional().default(""),
  addressLine: z.string().trim().max(240).optional().default(""),
  landmark: z.string().trim().max(160).optional().default(""),
  instructions: z.string().trim().max(400).optional().default(""),
});

export type ShopDeliveryAddress = z.infer<typeof shopDeliveryAddressSchema>;

export const EMPTY_SHOP_DELIVERY_ADDRESS: ShopDeliveryAddress = {
  city: "",
  addressLine: "",
  landmark: "",
  instructions: "",
};

/** True once the buyer has actually entered something (not just an empty form). */
export function hasDeliveryAddressContent(addr: ShopDeliveryAddress | null | undefined): boolean {
  return Boolean(addr?.addressLine?.trim() || addr?.city?.trim());
}

/**
 * Minimum bar for a USABLE address: a merchant/courier needs at least a
 * city and a street/landmark description to actually find the recipient.
 * Landmark and instructions stay optional extras.
 */
export function deliveryAddressRequiredError(
  needsPhysicalDelivery: boolean,
  addr: ShopDeliveryAddress | null | undefined,
): string | null {
  if (!needsPhysicalDelivery) return null;
  if (!addr?.city?.trim() || !addr?.addressLine?.trim()) {
    return "Add a delivery address (city + street/landmark) — this order contains a physical item.";
  }
  return null;
}

/**
 * Columns for the shop_orders insert. The recipient on the delivery
 * (name/phone) defaults to whoever should actually receive the parcel —
 * the gift recipient for a gift order, the buyer otherwise — but the caller
 * decides that and passes it in explicitly; this function never guesses.
 * Returns {} when the buyer left the address form empty (nothing to write;
 * every delivery_* column stays NULL, exactly like an order placed before
 * this slice existed).
 */
export function deliveryAddressColumnsForInsert(
  addr: ShopDeliveryAddress | null | undefined,
  opts: { countryCode?: string | null; recipientName: string; recipientPhone: string },
): Record<string, unknown> {
  if (!hasDeliveryAddressContent(addr)) return {};
  return {
    delivery_recipient_name: opts.recipientName.trim().slice(0, 80) || null,
    delivery_phone: opts.recipientPhone.trim().slice(0, 24) || null,
    delivery_country_code: opts.countryCode?.trim().toUpperCase().slice(0, 2) || null,
    delivery_city: addr?.city?.trim() || null,
    delivery_address_line: addr?.addressLine?.trim() || null,
    delivery_landmark: addr?.landmark?.trim() || null,
    delivery_instructions: addr?.instructions?.trim() || null,
  };
}
