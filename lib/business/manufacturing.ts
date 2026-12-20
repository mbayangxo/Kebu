import { z } from "zod";

export function canManageManufacturing(role: string | null | undefined) {
  return role === "founder" || role === "administrator" || role === "store_manager";
}

const isoDate = z.iso.date();

export const createBatchSchema = z.object({
  locationId: z.uuid(),
  recipeVersionId: z.uuid(),
  batchCode: z.string().trim().min(1).max(60),
  plannedQuantity: z.number().positive().max(1_000_000),
  unit: z.string().trim().min(1).max(20),
  packagingCostCents: z.number().int().min(0).max(100_000_000).optional(),
  batchDate: isoDate.optional(),
});
export type CreateBatchInput = z.infer<typeof createBatchSchema>;

export const recordConsumptionSchema = z.object({
  batchId: z.uuid(),
  inputLotId: z.uuid(),
  quantity: z.number().positive().max(1_000_000),
  unit: z.string().trim().min(1).max(20).optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export type RecordConsumptionInput = z.infer<typeof recordConsumptionSchema>;

export const completeBatchSchema = z.object({
  batchId: z.uuid(),
  actualYieldQuantity: z.number().positive().max(1_000_000),
  outputLotCode: z.string().trim().min(1).max(60),
  outputUnit: z.string().trim().min(1).max(20).optional(),
  packagingCostCents: z.number().int().min(0).max(100_000_000).optional(),
  expiresAt: isoDate.optional(),
});
export type CompleteBatchInput = z.infer<typeof completeBatchSchema>;

export const assignOrderLotSchema = z.object({
  orderId: z.uuid(),
  orderItemId: z.uuid().optional().nullable(),
  lotId: z.uuid(),
  quantity: z.number().positive().max(1_000_000),
  unit: z.string().trim().min(1).max(20).optional(),
  note: z.string().trim().min(1).max(500).optional(),
});
export type AssignOrderLotInput = z.infer<typeof assignOrderLotSchema>;

export type RecipeOption = {
  recipe_version_id: string;
  product_id: string;
  product_name: string;
  version: number;
  total_cost_cents: number;
  allergens: string[];
  gate_blocked: boolean;
};

export type BatchConsumptionLine = {
  input_lot_id: string;
  lot_code: string;
  quantity_consumed: number;
  unit_of_measure: string;
};

export type BatchRow = {
  reviews: { decision: "hold" | "release"; reason: string; reviewer: string; at: string }[];
  id: string;
  batch_code: string;
  status: "planned" | "in_progress" | "completed" | "cancelled";
  recipe_version_id: string;
  recipe_version: number;
  product_id: string;
  product_name: string;
  location_id: string;
  location_name: string;
  planned_quantity: number;
  actual_yield_quantity: number | null;
  unit_of_measure: string;
  packaging_cost_cents: number | null;
  batch_date: string;
  output_lot_id: string | null;
  output_lot_code: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  consumption: BatchConsumptionLine[];
};

export type EligibleOrderLine = {
  order_id: string;
  order_number: string | null;
  status: string;
  customer_name: string;
  created_at: string;
  order_item_id: string | null;
  product_id: string | null;
  product_name: string | null;
  quantity: number;
  already_assigned: number;
};

export type OrderLotConsumptionRow = {
  id: string;
  order_id: string;
  order_number: string | null;
  order_item_id: string | null;
  lot_id: string;
  lot_code: string;
  quantity_consumed: number;
  unit_of_measure: string;
  created_at: string;
};
