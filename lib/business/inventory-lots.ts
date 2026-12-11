import { z } from "zod";

export function canManageInventoryLots(role: string | null | undefined) {
  return role === "founder" || role === "administrator" || role === "store_manager";
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

export const producedFromLineSchema = z.object({
  sourceLotId: z.uuid(),
  quantityConsumed: z.number().positive().max(1_000_000),
  unitOfMeasure: z.string().trim().min(1).max(20),
});

export const receiveLotSchema = z
  .object({
    locationId: z.uuid(),
    productId: z.uuid(),
    lotCode: z.string().trim().min(1).max(60),
    sourceType: z.enum(["purchased", "produced"]),
    supplierName: z.string().trim().min(1).max(160).optional(),
    supplierLotCode: z.string().trim().min(1).max(80).optional(),
    quantity: z.number().positive().max(1_000_000),
    unit: z.string().trim().min(1).max(20),
    unitCostCents: z.number().int().min(0).max(100_000_000).optional(),
    receivedAt: z.iso.datetime({ offset: true }).optional(),
    productionDate: isoDate.optional(),
    expiresAt: isoDate.optional(),
    producedFrom: z.array(producedFromLineSchema).max(20).optional(),
  })
  .refine((v) => v.sourceType === "produced" || Boolean(v.supplierName), {
    message: "A supplier name is required for a purchased lot.",
    path: ["supplierName"],
  });
export type ReceiveLotInput = z.infer<typeof receiveLotSchema>;

export const recordMovementSchema = z
  .object({
    lotId: z.uuid(),
    movementType: z.enum(["consumption", "adjustment", "write_off"]),
    quantity: z.number().refine((n) => n !== 0, "Quantity must not be zero.").refine((n) => Math.abs(n) <= 1_000_000),
    note: z.string().trim().min(1).max(500).optional(),
  })
  .refine((v) => v.movementType === "adjustment" || v.quantity > 0, {
    message: "Enter the positive quantity consumed or written off.",
    path: ["quantity"],
  });
export type RecordMovementInput = z.infer<typeof recordMovementSchema>;

export type LotStockRow = {
  lot_id: string;
  lot_code: string;
  product_id: string;
  product_name: string;
  location_id: string;
  location_name: string;
  source_type: "purchased" | "produced";
  quantity_received: number;
  unit_of_measure: string;
  remaining_quantity: number;
  received_at: string;
  expires_at: string | null;
  quality_status: string;
};

export type AffectedOrder = {
  order_id: string;
  order_number: string | null;
  order_item_id: string | null;
  quantity_consumed: number;
  unit_of_measure: string;
  customer_name: string;
  status: string;
  created_at: string;
};

export type RecallTraceRow = {
  lot_id: string;
  lot_code: string;
  product_id: string;
  product_name: string;
  location_id: string;
  location_name: string;
  depth: number;
  remaining_quantity: number;
  unit_of_measure: string;
  affected_orders: AffectedOrder[];
};
