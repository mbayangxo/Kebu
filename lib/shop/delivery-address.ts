import { z } from "zod";

/**
 * Africa-first delivery address.
 *
 * Many delivery addresses on the continent have no street name or house
 * number. Riders find the buyer by neighbourhood (quartier), a landmark
 * ("behind the Total station, blue gate") and a phone call. So:
 *   - `area` (neighbourhood) and `city` are required, `street` is optional;
 *   - a landmark OR a street is required, so a rider always has something to
 *     look for;
 *   - the delivery phone is required and may differ from the buyer's phone
 *     (gifts, office deliveries);
 *   - `plusCode` and `lat`/`lng` are optional, for buyers who share a pin.
 *
 * Every order keeps an immutable snapshot of this object in
 * shop_orders.delivery_address. Saved addresses live in the customer's own
 * address book (shop_customer_addresses), which merchants cannot read.
 *
 * `toDispatchPayload` is the provider-neutral shape a delivery network
 * (JELI, JOKO's delivery network, a courier) receives. No provider is wired
 * to it yet: it exists so that integration is a mapping, not a schema change.
 */

const text = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v),
    z.string().max(max),
  );
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.replace(/\s+/g, " ").trim() === "" ? undefined : typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v),
    z.string().max(max).optional(),
  );

/** Open Location Code ("plus code"), full or short form, e.g. 9C3W9QCJ+2V or QCJ2+V2 Dakar. */
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{0,3}(?:\s.+)?$/i;

export const DELIVERY_ADDRESS_VERSION = 1 as const;

export const deliveryAddressSchema = z
  .object({
    recipientName: optionalText(80),
    phone: text(24).pipe(z.string().min(8, "Add a phone number the rider can call.")),
    countryCode: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toUpperCase() : v),
      z.string().regex(/^[A-Z]{2}$/, "Choose a country."),
    ),
    /** Region / state / province (optional — many sellers deliver in one city). */
    region: optionalText(80),
    city: text(80).pipe(z.string().min(2, "Add the city or town.")),
    /** Neighbourhood, quartier, estate or village. */
    area: text(80).pipe(z.string().min(2, "Add the neighbourhood or quartier.")),
    street: optionalText(120),
    /** House, building, compound, floor or apartment. */
    building: optionalText(80),
    landmark: optionalText(160),
    instructions: optionalText(300),
    postalCode: optionalText(16),
    plusCode: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v),
      z.string().max(40).regex(PLUS_CODE, "That plus code doesn't look right.").optional(),
    ),
    lat: z.number().gte(-90).lte(90).optional(),
    lng: z.number().gte(-180).lte(180).optional(),
  })
  .strict()
  .superRefine((a, ctx) => {
    if (!a.landmark && !a.street) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["landmark"],
        message: "Add a landmark or a street so the rider can find you.",
      });
    }
    if ((a.lat === undefined) !== (a.lng === undefined)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lat"], message: "A map pin needs both latitude and longitude." });
    }
  });

export type DeliveryAddress = z.infer<typeof deliveryAddressSchema>;

/** Stored snapshot on the order (adds a version so the shape can evolve safely). */
export type StoredDeliveryAddress = DeliveryAddress & { v: typeof DELIVERY_ADDRESS_VERSION };

export function deliveryAddressForStorage(a: DeliveryAddress): StoredDeliveryAddress {
  const out: Record<string, unknown> = { v: DELIVERY_ADDRESS_VERSION };
  for (const [k, val] of Object.entries(a)) if (val !== undefined && val !== "") out[k] = val;
  return out as StoredDeliveryAddress;
}

/** Read a stored snapshot defensively (old or hand-edited rows never crash a receipt). */
export function readStoredDeliveryAddress(raw: unknown): DeliveryAddress | null {
  if (!raw || typeof raw !== "object") return null;
  const rest = { ...(raw as Record<string, unknown>) };
  delete rest.v;
  const parsed = deliveryAddressSchema.safeParse(rest);
  return parsed.success ? parsed.data : null;
}

const COUNTRY_NAMES: Record<string, string> = {
  SN: "Senegal", GM: "The Gambia", GN: "Guinea", GW: "Guinea-Bissau", ML: "Mali", MR: "Mauritania",
  CI: "Côte d’Ivoire", BF: "Burkina Faso", NE: "Niger", TG: "Togo", BJ: "Benin", GH: "Ghana",
  NG: "Nigeria", CM: "Cameroon", GA: "Gabon", CG: "Congo", CD: "DR Congo", KE: "Kenya", TZ: "Tanzania",
  UG: "Uganda", RW: "Rwanda", ET: "Ethiopia", ZA: "South Africa", MA: "Morocco", EG: "Egypt",
  FR: "France", US: "United States", GB: "United Kingdom", CA: "Canada",
};

/** Countries offered first in the picker — West Africa first, then the wider continent and diaspora. */
export const DELIVERY_COUNTRY_OPTIONS: { code: string; name: string }[] = Object.entries(COUNTRY_NAMES).map(
  ([code, name]) => ({ code, name }),
);

export function countryName(code: string): string {
  const c = code.toUpperCase();
  if (COUNTRY_NAMES[c]) return COUNTRY_NAMES[c]!;
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(c) ?? c;
  } catch {
    return c;
  }
}

/**
 * Lines in the order a rider reads them: who, where in the neighbourhood,
 * what to look for, then city/country. Never invents a street.
 */
export function formatDeliveryAddressLines(a: DeliveryAddress, opts: { includeRecipient?: boolean } = {}): string[] {
  const lines: string[] = [];
  if (opts.includeRecipient !== false && a.recipientName) lines.push(`${a.recipientName} · ${a.phone}`);
  else if (opts.includeRecipient !== false) lines.push(a.phone);
  const place = [a.building, a.street].filter(Boolean).join(", ");
  if (place) lines.push(place);
  lines.push(a.area);
  if (a.landmark) lines.push(`Landmark: ${a.landmark}`);
  lines.push([a.city, a.region, a.postalCode].filter(Boolean).join(", "));
  lines.push(countryName(a.countryCode));
  if (a.plusCode) lines.push(`Plus code: ${a.plusCode}`);
  if (a.instructions) lines.push(`Instructions: ${a.instructions}`);
  return lines;
}

/** One line for a compact list ("Sacré-Cœur 3, Dakar · near Total station"). */
export function summarizeDeliveryAddress(a: DeliveryAddress): string {
  const where = [a.area, a.city].filter(Boolean).join(", ");
  return a.landmark ? `${where} · ${a.landmark}` : a.street ? `${a.street}, ${where}` : where;
}

/** Provider-neutral payload for a delivery network. Not sent anywhere yet. */
export function toDispatchPayload(a: DeliveryAddress, order: { orderNumber: string; customerName: string }) {
  return {
    schema: "kebu.delivery_address.v1" as const,
    reference: order.orderNumber,
    contact: { name: a.recipientName || order.customerName, phone: a.phone },
    location: {
      countryCode: a.countryCode,
      region: a.region ?? null,
      city: a.city,
      area: a.area,
      street: a.street ?? null,
      building: a.building ?? null,
      postalCode: a.postalCode ?? null,
      landmark: a.landmark ?? null,
      plusCode: a.plusCode ?? null,
      coordinates: a.lat !== undefined && a.lng !== undefined ? { lat: a.lat, lng: a.lng } : null,
    },
    instructions: a.instructions ?? null,
  };
}

export type FulfilmentLine = { isDigital: boolean };

/**
 * Whether checkout must collect a delivery address. Only physical goods that
 * travel to the buyer need one: digital-only orders, pickup and dine-in never do.
 * A mixed cart (digital + physical) does, for the physical part.
 */
export function requiresDeliveryAddress(opts: {
  lines: FulfilmentLine[];
  orderType?: string | null;
}): boolean {
  if (opts.orderType === "pickup" || opts.orderType === "dine_in") return false;
  return opts.lines.some((l) => !l.isDigital);
}

/** Saved address-book entry (customer-owned; merchants never see the book). */
export const savedAddressInputSchema = z.object({
  label: optionalText(40),
  address: deliveryAddressSchema,
  isDefault: z.boolean().optional(),
});
export type SavedAddressInput = z.infer<typeof savedAddressInputSchema>;
export type SavedDeliveryAddress = {
  id: string;
  label: string | null;
  address: DeliveryAddress;
  isDefault: boolean;
  updatedAt: string;
};

export const MAX_SAVED_ADDRESSES = 20;

/** Additive checkout field group, composed with `.and(...)` like the gift and order-type groups. */
export const deliveryFieldsSchema = z.object({
  deliveryAddress: deliveryAddressSchema.optional(),
  /** Signed-in buyers only: also add this address to their own address book. */
  saveDeliveryAddress: z.boolean().optional(),
});
export type DeliveryFields = z.infer<typeof deliveryFieldsSchema>;

/** Same address, ignoring formatting noise — used to avoid saving duplicates. */
export function sameDeliveryAddress(a: DeliveryAddress, b: DeliveryAddress): boolean {
  const key = (x: DeliveryAddress) =>
    JSON.stringify(
      Object.entries(deliveryAddressForStorage(x))
        .filter(([k]) => k !== "v" && k !== "instructions")
        .map(([k, v]) => [k, typeof v === "string" ? v.toLowerCase() : v])
        .sort(([x1], [x2]) => String(x1).localeCompare(String(x2))),
    );
  return key(a) === key(b);
}

/**
 * --- Older, simpler flat-column delivery-address helpers, kept alongside the
 * structured-snapshot system above: lib/shop/cart-order.ts, lib/shop/create-order.ts,
 * app/api/shop/quick-buy/route.ts and app/api/public/sites/[subdomain]/orders/route.ts
 * still call these directly for order rows that store delivery_address_line /
 * delivery_city / etc. as separate columns rather than one delivery_address jsonb
 * snapshot. Consolidation note (branch merge, 2026-12-23): both real call-site
 * groups exist in the merged tree, so both implementations are kept rather than
 * one silently dropped; unifying them onto one schema is real follow-up work, not
 * done in this pass.
 */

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
