import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import {
  assignOrderLotSchema,
  canManageManufacturing,
  completeBatchSchema,
  createBatchSchema,
  recordConsumptionSchema,
} from "@/lib/business/manufacturing";
import { loadBusinessCapabilityStatus } from "@/lib/entitlements/business-capabilities";
import { sanitizeApiError } from "@/lib/sanitize-error";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
type Context = { params: Promise<{ id: string }> };

const action = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("review_batch"), batchId: z.uuid(), revision: z.int().nonnegative(),
    decision: z.enum(["hold", "release"]), reason: z.string().trim().min(5).max(500),
  }),
  z.object({ type: z.literal("create_batch"), batch: createBatchSchema }),
  z.object({ type: z.literal("start_batch"), batchId: z.uuid() }),
  z.object({ type: z.literal("record_consumption"), consumption: recordConsumptionSchema }),
  z.object({ type: z.literal("complete_batch"), completion: completeBatchSchema }),
  z.object({ type: z.literal("cancel_batch"), batchId: z.uuid() }),
  z.object({ type: z.literal("assign_order_lot"), assignment: assignOrderLotSchema }),
]);

async function access(ctx: Context) {
  const auth = await requireUser();
  if ("error" in auth) return { error: auth.error };
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return { error: json({ error: "Business not found." }, 404) };
  const { data, error } = await auth.supabase
    .from("business_members")
    .select("role")
    .eq("business_id", id)
    .eq("user_id", auth.user.id)
    .eq("status", "active")
    .maybeSingle();
  if (error) return { error: json({ error: "Could not verify Manufacturing access." }, 503) };
  if (!canManageManufacturing(data?.role)) return { error: json({ error: "Manufacturing is available to founders, administrators and store managers." }, 403) };
  return { db: auth.supabase, id };
}

export async function GET(_req: Request, ctx: Context) {
  const acc = await access(ctx);
  if ("error" in acc) return acc.error;
  const { db, id } = acc;

  const capability = await loadBusinessCapabilityStatus(db, id, "manufacturing");
  if (capability !== "active") {
    // Real denial, not a hidden button: no batch/recipe/order data is ever
    // fetched for a business without an active Manufacturing grant (RLS/RPC
    // backs this up independently — every function below re-checks
    // business_has_capability(...,'manufacturing')).
    return json({ capability, inventoryLotsActive: false, locations: [], recipes: [], batches: [], eligibleOrders: [], orderConsumption: [] });
  }

  const inventoryLotsCapability = await loadBusinessCapabilityStatus(db, id, "inventory_lots");

  const [locations, recipes, batches, eligibleOrders, orderConsumption] = await Promise.all([
    db.from("business_locations").select("id,name").eq("business_id", id).eq("active", true).order("name"),
    db.rpc("manufacturing_recipe_options", { p_business: id }),
    db.rpc("manufacturing_reviewed_batches", { p_business: id }),
    db.rpc("manufacturing_eligible_orders", { p_business: id }),
    db.rpc("manufacturing_order_lot_consumption", { p_business: id }),
  ]);
  if (locations.error || recipes.error || batches.error || eligibleOrders.error || orderConsumption.error) {
    return json({ error: "Manufacturing could not load." }, 503);
  }
  return json({
    capability,
    inventoryLotsActive: inventoryLotsCapability === "active",
    locations: locations.data,
    recipes: recipes.data,
    batches: batches.data,
    eligibleOrders: eligibleOrders.data,
    orderConsumption: orderConsumption.data,
  });
}

export async function POST(req: Request, ctx: Context) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "JSON required." }, 415);
  const acc = await access(ctx);
  if ("error" in acc) return acc.error;
  const { db, id } = acc;

  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the batch details and try again." }, 400);
  const op = parsed.data;

  if (op.type === "review_batch") {
    const result = await db.rpc("review_production_batch", {
      p_business: id, p_batch: op.batchId, p_revision: op.revision,
      p_decision: op.decision, p_reason: op.reason,
    });
    if (result.error?.code === "42501") return json({ error: "Manufacturing access required." }, 403);
    if (result.error) return json({ error: "Review could not be saved. Reload and check the current batch status." }, 409);
    return json({ revision: result.data });
  }

  if (op.type === "create_batch") {
    const b = op.batch;
    const r = await db.rpc("create_production_batch", {
      p_business: id,
      p_location: b.locationId,
      p_recipe_version: b.recipeVersionId,
      p_batch_code: b.batchCode,
      p_planned_quantity: b.plannedQuantity,
      p_unit: b.unit,
      p_packaging_cost_cents: b.packagingCostCents ?? null,
      p_batch_date: b.batchDate ?? null,
    });
    if (r.error?.code === "23505") return json({ error: "A batch with this code already exists for this business." }, 409);
    if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not create the batch.") }, 409);
    return json({ batch: r.data }, 201);
  }

  if (op.type === "start_batch") {
    const r = await db.rpc("start_production_batch", { p_business: id, p_batch: op.batchId });
    if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not start the batch.") }, 409);
    return json({ batch: r.data });
  }

  if (op.type === "record_consumption") {
    const c = op.consumption;
    const r = await db.rpc("record_batch_consumption", {
      p_business: id,
      p_batch: c.batchId,
      p_input_lot: c.inputLotId,
      p_quantity: c.quantity,
      p_unit: c.unit ?? null,
      p_note: c.note ?? null,
    });
    if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not record the consumption.") }, 409);
    return json({ consumption: r.data }, 201);
  }

  if (op.type === "complete_batch") {
    const c = op.completion;
    const r = await db.rpc("complete_production_batch", {
      p_business: id,
      p_batch: c.batchId,
      p_actual_yield_quantity: c.actualYieldQuantity,
      p_output_lot_code: c.outputLotCode,
      p_output_unit: c.outputUnit ?? null,
      p_packaging_cost_cents: c.packagingCostCents ?? null,
      p_expires_at: c.expiresAt ?? null,
    });
    if (r.error?.message.includes("production_batch_quality_hold")) {
      return json({ error: "A quality hold blocks completion. Reload to review the reason." }, 409);
    }
    if (r.error?.code === "23505") return json({ error: "A lot with this code already exists for this business." }, 409);
    if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not complete the batch.") }, 409);
    return json({ batch: r.data });
  }

  if (op.type === "cancel_batch") {
    const r = await db.rpc("cancel_production_batch", { p_business: id, p_batch: op.batchId });
    if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not cancel the batch.") }, 409);
    return json({ batch: r.data });
  }

  const a = op.assignment;
  const r = await db.rpc("assign_order_line_lot_consumption", {
    p_business: id,
    p_order: a.orderId,
    p_order_item: a.orderItemId ?? null,
    p_lot: a.lotId,
    p_quantity: a.quantity,
    p_unit: a.unit ?? null,
    p_note: a.note ?? null,
  });
  if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not assign the lot to this order.") }, 409);
  return json({ consumption: r.data }, 201);
}
