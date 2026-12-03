import { z } from "zod";
import { SHOP_ORDER_TYPES } from "@/lib/create/site-commerce";

/**
 * Shared "digital ordering" fields for single-item + cart checkout — the
 * same kind of additive field group as shopGiftFieldsSchema (lib/shop/gift-order.ts):
 * composed with `.and(...)` onto shopCartCheckoutSchema / shopOrderInputSchema.
 *
 * A checkout with no orderType (today's default) behaves exactly as before —
 * no order_type/table_number/prep_status column is ever written for it, and
 * it never appears in the kitchen/fulfillment queue (see update-prep-progress.ts).
 */
export const orderTypeFieldsSchema = z
  .object({
    orderType: z.enum(SHOP_ORDER_TYPES).optional(),
    tableNumber: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      z.string().trim().max(20).optional(),
    ),
  })
  .superRefine((data, ctx) => {
    if (data.tableNumber && data.orderType !== "dine_in") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "A table number only applies to a dine-in order.",
        path: ["tableNumber"],
      });
    }
  });

export type OrderTypeFields = z.infer<typeof orderTypeFieldsSchema>;

/** Kitchen/fulfillment prep queue — received -> preparing -> ready -> completed. */
export const PREP_STATUSES = ["received", "preparing", "ready", "completed"] as const;
export type PrepStatus = (typeof PREP_STATUSES)[number];

/**
 * Columns for a NEW order's insert. Only an order with a chosen orderType
 * enters the prep queue at all — set once, at creation, never re-derived
 * later (the merchant advances it from the queue; see update-prep-progress.ts).
 */
export function orderTypeColumnsForInsert(fields: OrderTypeFields): Record<string, unknown> {
  if (!fields.orderType) return {};
  const now = new Date().toISOString();
  return {
    order_type: fields.orderType,
    table_number: fields.orderType === "dine_in" && fields.tableNumber ? fields.tableNumber : null,
    prep_status: "received" as const,
    prep_updated_at: now,
  };
}
