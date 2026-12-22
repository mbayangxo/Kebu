import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { canManageInventoryLots, receiveLotSchema, recordMovementSchema } from "@/lib/business/inventory-lots";
import { loadBusinessCapabilityStatus } from "@/lib/entitlements/business-capabilities";
import { sanitizeApiError } from "@/lib/sanitize-error";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
type Context = { params: Promise<{ id: string }> };

const action = z.discriminatedUnion("type", [
  z.object({ type: z.literal("receive"), lot: receiveLotSchema }),
  z.object({ type: z.literal("movement"), movement: recordMovementSchema }),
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
  if (error) return { error: json({ error: "Could not verify Inventory Lots access." }, 503) };
  if (!canManageInventoryLots(data?.role)) return { error: json({ error: "Inventory Lots is available to founders, administrators and store managers." }, 403) };
  return { db: auth.supabase, id };
}

export async function GET(req: Request, ctx: Context) {
  const acc = await access(ctx);
  if ("error" in acc) return acc.error;
  const { db, id } = acc;

  const capability = await loadBusinessCapabilityStatus(db, id, "inventory_lots");
  if (capability !== "active") {
    // Real denial, not a hidden button: no lot data is ever fetched or returned
    // for a business without an active grant (RLS backs this up independently —
    // see supabase/migrations/20261204010000_inventory_lots.sql).
    return json({ capability, locations: [], products: [], lots: [] });
  }

  const traceFor = new URL(req.url).searchParams.get("trace");
  if (traceFor) {
    if (!z.uuid().safeParse(traceFor).success) return json({ error: "Invalid lot." }, 400);
    const trace = await db.rpc("inventory_lot_recall_trace", { p_business: id, p_lot: traceFor });
    if (trace.error) return json({ error: "Could not load the recall trace." }, 503);
    return json({ capability, trace: trace.data });
  }

  // project_products is read through a security-definer RPC, not a direct
  // table query: its own RLS only lets the project's owner_id read it (see
  // the RPC's own comment), which would silently hide products from an
  // administrator/store_manager who didn't personally create the website.
  const [locations, products, lots] = await Promise.all([
    db.from("business_locations").select("id,name").eq("business_id", id).eq("active", true).order("name"),
    db.rpc("inventory_lot_eligible_products", { p_business: id }),
    db.rpc("inventory_lot_stock", { p_business: id }),
  ]);
  if (locations.error || products.error || lots.error) return json({ error: "Inventory Lots could not load." }, 503);
  return json({ capability, locations: locations.data, products: products.data, lots: lots.data });
}

export async function POST(req: Request, ctx: Context) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "JSON required." }, 415);
  const acc = await access(ctx);
  if ("error" in acc) return acc.error;
  const { db, id } = acc;

  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the lot details and try again." }, 400);
  const op = parsed.data;

  if (op.type === "receive") {
    const l = op.lot;
    const r = await db.rpc("receive_inventory_lot", {
      p_business: id,
      p_location: l.locationId,
      p_product: l.productId,
      p_lot_code: l.lotCode,
      p_source_type: l.sourceType,
      p_supplier_name: l.supplierName ?? null,
      p_supplier_lot_code: l.supplierLotCode ?? null,
      p_quantity: l.quantity,
      p_unit: l.unit,
      p_unit_cost_cents: l.unitCostCents ?? null,
      p_received_at: l.receivedAt ?? null,
      p_production_date: l.productionDate ?? null,
      p_expires_at: l.expiresAt ?? null,
      p_produced_from: l.producedFrom?.length
        ? l.producedFrom.map((s) => ({ source_lot_id: s.sourceLotId, quantity_consumed: s.quantityConsumed, unit_of_measure: s.unitOfMeasure }))
        : null,
    });
    if (r.error?.code === "23505") return json({ error: "A lot with this code already exists for this business." }, 409);
    if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not record the received lot.") }, 409);
    return json({ lot: r.data }, 201);
  }

  const m = op.movement;
  const r = await db.rpc("record_lot_movement", {
    p_business: id,
    p_lot: m.lotId,
    p_movement_type: m.movementType,
    p_quantity: m.quantity,
    p_note: m.note ?? null,
  });
  if (r.error) return json({ error: sanitizeApiError(r.error.message, "Could not record the movement.") }, 409);
  return json({ movement: r.data }, 201);
}
