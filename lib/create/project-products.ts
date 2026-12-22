import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

const imageUrl = z.union([
  z.literal(""),
  z.string().trim().url().max(500),
  z
    .string()
    .trim()
    .max(500)
    .regex(/^\/[a-zA-Z0-9._\-/]+$/),
]);

export const projectProductSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).default(""),
  priceLabel: z.string().trim().max(60).default(""),
  /** Numeric XOF for JOKO checkout. Null/omit = parse from priceLabel when possible. */
  priceXof: z.number().int().min(0).max(50_000_000).nullable().optional(),
  /** Product UPC / barcode (unique per shop when set). */
  upc: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z
        .string()
        .trim()
        .max(32)
        .transform((s) => s.toUpperCase().replace(/\s+/g, ""))
        .refine((s) => /^[A-Z0-9_-]{4,32}$/.test(s), "UPC must be 4–32 letters/numbers")
        .nullable()
        .optional(),
    )
    .optional(),
  /** Merchant SKU (unique per shop when set). */
  sku: z
    .preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? null : v),
      z
        .string()
        .trim()
        .max(40)
        .transform((s) => s.toUpperCase().replace(/\s+/g, ""))
        .refine((s) => /^[A-Z0-9._-]{1,40}$/.test(s), "SKU invalid")
        .nullable()
        .optional(),
    )
    .optional(),
  /** When true, stockQty is enforced on place-order / cart checkout. */
  trackStock: z.boolean().optional().default(false),
  /** Units left when trackStock is true. Null when not tracking. */
  stockQty: z.number().int().min(0).max(1_000_000).nullable().optional(),
  /** C8: recurring product — customers subscribe instead of one-shot order. */
  isSubscription: z.boolean().optional().default(false),
  subscriptionInterval: z
    .enum(["weekly", "monthly", "quarterly", "yearly"])
    .nullable()
    .optional(),
  imageUrl: imageUrl.default(""),
  whatsappOrderMessage: z.string().trim().max(300).default(""),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional().default(true),
  /** Menu/catalog grouping label (e.g. "Starters", "Mains", "Drinks"). Shared by Shop and a restaurant's menu. */
  category: z.string().trim().max(60).optional().default(""),
  /** Sold-out toggle — independent of isActive (which removes the item from the storefront entirely). */
  isAvailable: z.boolean().optional().default(true),
});

export type ProjectProductInput = z.infer<typeof projectProductSchema>;

export type ProjectProductRow = {
  id: string;
  project_id: string;
  business_id: string | null;
  name: string;
  description: string;
  price_label: string;
  price_xof?: number | null;
  upc?: string | null;
  sku?: string | null;
  track_stock?: boolean;
  stock_qty?: number | null;
  is_subscription?: boolean;
  subscription_interval?: "weekly" | "monthly" | "quarterly" | "yearly" | null;
  has_variants?: boolean;
  /** D1: digital product delivery (supabase/migrations/20261105235800_promote_shop_digital_downloads.sql). */
  is_digital?: boolean;
  digital_file_path?: string | null;
  digital_file_name?: string | null;
  /** Digital ordering (supabase/migrations/20261203090000_shop_menu_categories_and_availability.sql). */
  category?: string;
  is_available?: boolean;
  image_url: string;
  whatsapp_order_message: string;
  sort_order: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

/** Full select, including menu category + sold-out toggle (migration 20261203090000). */
const PRODUCT_SELECT_MENU =
  "id, project_id, business_id, name, description, price_label, price_xof, upc, sku, track_stock, stock_qty, is_subscription, subscription_interval, is_digital, digital_file_path, digital_file_name, category, is_available, image_url, whatsapp_order_message, sort_order, is_active, created_at, updated_at";

/** Fallback for a database that has applied digital downloads but not yet the menu-category promotion. */
const PRODUCT_SELECT_DIGITAL =
  "id, project_id, business_id, name, description, price_label, price_xof, upc, sku, track_stock, stock_qty, is_subscription, subscription_interval, is_digital, digital_file_path, digital_file_name, image_url, whatsapp_order_message, sort_order, is_active, created_at, updated_at";

/** Fallback for a database that has not yet applied the digital-downloads promotion. */
const PRODUCT_SELECT =
  "id, project_id, business_id, name, description, price_label, price_xof, upc, sku, track_stock, stock_qty, is_subscription, subscription_interval, image_url, whatsapp_order_message, sort_order, is_active, created_at, updated_at";

const PRODUCT_SELECT_LEGACY =
  "id, project_id, business_id, name, description, price_label, image_url, whatsapp_order_message, sort_order, is_active, created_at, updated_at";

const PRODUCT_SELECT_MID =
  "id, project_id, business_id, name, description, price_label, price_xof, image_url, whatsapp_order_message, sort_order, is_active, created_at, updated_at";

const PRODUCT_SELECT_CODES =
  "id, project_id, business_id, name, description, price_label, price_xof, upc, sku, track_stock, stock_qty, image_url, whatsapp_order_message, sort_order, is_active, created_at, updated_at";

export { PRODUCT_SELECT_MENU, PRODUCT_SELECT_DIGITAL, PRODUCT_SELECT, PRODUCT_SELECT_LEGACY, PRODUCT_SELECT_MID, PRODUCT_SELECT_CODES };

export type InsertProjectProductResult =
  | { ok: true; product: Record<string, unknown> }
  | { ok: false; status: number; error: string; detail?: string };

/**
 * Real insert for the shop catalog — same table, same schema-drift fallback
 * chain (is_subscription -> track_stock -> upc/sku -> price_xof) the single
 * "add a product" route has always used. Extracted so the fast store-onboarding
 * path (lib/business/store-onboarding.ts) adds its first products through the
 * exact same write path a merchant's own "Add product" button uses — never a
 * second, parallel insert — instead of duplicating this fallback logic.
 *
 * Callers remain responsible for anything that is a policy decision rather
 * than a raw write: seller-trust / plan-limit gates, and the post-write
 * side effects (readiness recalculation, syncing into the website's own
 * Products section) a caller may or may not want for every row in a batch.
 */
export async function insertProjectProduct(
  supabase: SupabaseClient,
  opts: { projectId: string; businessId: string | null; input: ProjectProductInput },
): Promise<InsertProjectProductResult> {
  const { projectId, businessId, input } = opts;

  const { data: last } = await supabase
    .from("project_products")
    .select("sort_order")
    .eq("project_id", projectId)
    .order("sort_order", { ascending: false })
    .limit(1)
    .maybeSingle();

  const sortOrder = input.sortOrder ?? (last?.sort_order ?? 0) + 1;

  const insertRow: Record<string, unknown> = {
    project_id: projectId,
    business_id: businessId,
    name: input.name,
    description: input.description,
    price_label: input.priceLabel,
    image_url: input.imageUrl,
    whatsapp_order_message: input.whatsappOrderMessage,
    sort_order: sortOrder,
    is_active: input.isActive ?? true,
  };
  if (input.priceXof !== undefined) {
    insertRow.price_xof = input.priceXof;
  }
  if (input.upc !== undefined) {
    insertRow.upc = input.upc;
  }
  if (input.sku !== undefined) {
    insertRow.sku = input.sku;
  }
  if (input.trackStock !== undefined) {
    insertRow.track_stock = input.trackStock;
    insertRow.stock_qty = input.trackStock ? (input.stockQty ?? 0) : null;
  }
  if (input.isSubscription !== undefined) {
    insertRow.is_subscription = input.isSubscription;
    insertRow.subscription_interval = input.isSubscription ? (input.subscriptionInterval ?? "monthly") : null;
  }
  if (input.category !== undefined) {
    insertRow.category = input.category;
  }
  if (input.isAvailable !== undefined) {
    insertRow.is_available = input.isAvailable;
  }

  const firstAttempt = await supabase
    .from("project_products")
    .insert(insertRow)
    .select(PRODUCT_SELECT_MENU)
    .single();
  // Declared as a plain record (not the select-string-derived literal type)
  // so every fallback tier below — each selecting a different, narrower set
  // of columns as it strips fields a not-yet-migrated database lacks — can
  // assign its own differently-shaped result without a type error.
  let product: Record<string, unknown> | null = firstAttempt.data;
  let error = firstAttempt.error;

  if (error && /category|is_available/i.test(error.message ?? "")) {
    delete insertRow.category;
    delete insertRow.is_available;
    const retry = await supabase.from("project_products").insert(insertRow).select(PRODUCT_SELECT).single();
    product = retry.data ? { ...retry.data, category: "", is_available: true } : null;
    error = retry.error;
  }

  if (error && /is_subscription|subscription_interval/i.test(error.message ?? "")) {
    delete insertRow.is_subscription;
    delete insertRow.subscription_interval;
    const retry = await supabase.from("project_products").insert(insertRow).select(PRODUCT_SELECT_CODES).single();
    product = retry.data ? { ...retry.data, is_subscription: false, subscription_interval: null } : null;
    error = retry.error;
  }

  if (error && /track_stock|stock_qty/i.test(error.message ?? "")) {
    delete insertRow.track_stock;
    delete insertRow.stock_qty;
    const retry = await supabase.from("project_products").insert(insertRow).select(PRODUCT_SELECT_CODES).single();
    product = retry.data
      ? { ...retry.data, track_stock: false, stock_qty: null, is_subscription: false, subscription_interval: null }
      : null;
    error = retry.error;
  }

  if (error && /upc|sku/i.test(error.message ?? "")) {
    if (/duplicate|unique/i.test(error.message ?? "")) {
      return { ok: false, status: 409, error: "That UPC or SKU is already used on another product in this shop." };
    }
    delete insertRow.upc;
    delete insertRow.sku;
    const retry = await supabase.from("project_products").insert(insertRow).select(PRODUCT_SELECT_MID).single();
    product = retry.data
      ? {
          ...retry.data,
          upc: null,
          sku: null,
          track_stock: false,
          stock_qty: null,
          is_subscription: false,
          subscription_interval: null,
        }
      : null;
    error = retry.error;
  }

  if (error && /price_xof/i.test(error.message ?? "")) {
    delete insertRow.price_xof;
    delete insertRow.upc;
    delete insertRow.sku;
    const retry = await supabase.from("project_products").insert(insertRow).select(PRODUCT_SELECT_LEGACY).single();
    product = retry.data
      ? {
          ...retry.data,
          price_xof: null,
          upc: null,
          sku: null,
          track_stock: false,
          stock_qty: null,
          is_subscription: false,
          subscription_interval: null,
        }
      : null;
    error = retry.error;
  }

  if (error || !product) {
    return {
      ok: false,
      status: /duplicate|unique/i.test(error?.message ?? "") ? 409 : 500,
      error: error?.message?.includes("does not exist")
        ? "Products table missing. Apply migration 022."
        : /duplicate|unique/i.test(error?.message ?? "")
          ? "That UPC or SKU is already used on another product in this shop."
          : "Could not save product.",
      detail: error?.message,
    };
  }

  return { ok: true, product };
}

export function productRowToSectionItem(
  row: ProjectProductRow,
  variants?: {
    id: string;
    name: string;
    option1: string;
    option2: string;
    option3: string;
    price_label: string;
    image_url: string;
    is_active: boolean;
  }[],
) {
  const activeVariants = (variants ?? []).filter((v) => v.is_active);
  return {
    name: row.name,
    description: row.description,
    priceLabel: row.price_label,
    imageUrl: row.image_url,
    whatsappMessage: row.whatsapp_order_message,
    productId: row.id,
    isSubscription: Boolean(row.is_subscription),
    subscriptionInterval: row.subscription_interval ?? undefined,
    category: row.category || undefined,
    isAvailable: row.is_available !== false,
    hasVariants: Boolean(row.has_variants) || activeVariants.length > 0,
    variants: activeVariants.map((v) => ({
      id: v.id,
      name: v.name,
      option1: v.option1,
      option2: v.option2,
      option3: v.option3,
      priceLabel: v.price_label,
      imageUrl: v.image_url,
    })),
  };
}
