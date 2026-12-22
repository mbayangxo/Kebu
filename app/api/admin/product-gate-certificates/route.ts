import { NextResponse } from "next/server";
import { z } from "zod";
import { assertAdminCookie, assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { createServiceClient } from "@/lib/opportunity/admin";
import { PRODUCT_GATE_BUCKET } from "@/lib/business/product-gate";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

/**
 * Admin review for product_gate_certificates (Food & Manufacturing
 * Capabilities Plan, Slice 2) — the only way a certificate's status ever
 * changes. Same Kebu Record admin-cookie gate and shape as
 * app/api/admin/employer-reviews/route.ts and
 * app/api/admin/business-capabilities/route.ts; the actual write goes
 * through the service-role-only product_gate_review_certificate() RPC
 * (supabase/migrations/20261204020000_recipe_lab_and_product_gate.sql),
 * never a direct table write.
 */
const decisionSchema = z.object({
  certificateId: z.uuid(),
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().min(1).max(2000).optional(),
});

export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) return json({ error: "Kebu Record sign-in required." }, 401);
  const url = new URL(req.url);
  const statusFilter = url.searchParams.get("status");

  const db = createServiceClient();
  if (!db) return json({ error: "Review service unavailable." }, 503);

  let query = db
    .from("product_gate_certificates")
    .select(
      "id,business_id,product_id,ingredient_name,certificate_type,issuing_body,certificate_number,storage_path,file_name,mime_type,size_bytes,expires_at,status,reviewed_at,reviewed_note,created_at",
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (statusFilter === "pending" || statusFilter === "approved" || statusFilter === "rejected") query = query.eq("status", statusFilter);
  const certs = await query;
  if (certs.error) return json({ error: "Could not load certificates." }, 503);

  const businessIds = [...new Set(certs.data.map((c) => c.business_id))];
  const productIds = [...new Set(certs.data.map((c) => c.product_id).filter((v): v is string => Boolean(v)))];
  const [businesses, products, signed] = await Promise.all([
    businessIds.length ? db.from("businesses").select("id,legal_name,trading_name").in("id", businessIds) : Promise.resolve({ data: [], error: null }),
    productIds.length ? db.from("project_products").select("id,name").in("id", productIds) : Promise.resolve({ data: [], error: null }),
    Promise.all(certs.data.map((c) => db.storage.from(PRODUCT_GATE_BUCKET).createSignedUrl(c.storage_path, 3600))),
  ]);
  if (businesses.error || products.error) return json({ error: "Could not load certificate context." }, 503);
  const businessById = new Map(businesses.data.map((b) => [b.id, b.trading_name || b.legal_name]));
  const productById = new Map(products.data.map((p) => [p.id, p.name]));

  return json({
    certificates: certs.data.map((c, i) => ({
      ...c,
      business_name: businessById.get(c.business_id) ?? c.business_id,
      product_name: c.product_id ? (productById.get(c.product_id) ?? null) : null,
      downloadUrl: signed[i]?.data?.signedUrl ?? null,
    })),
  });
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req);
  if (blocked) return blocked;
  if (!(await assertAdminCookie(req))) return json({ error: "Kebu Record sign-in required." }, 401);
  const parsed = decisionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Choose a certificate and a decision." }, 400);
  const db = createServiceClient();
  if (!db) return json({ error: "Review service unavailable." }, 503);

  const r = await db.rpc("product_gate_review_certificate", {
    p_certificate: parsed.data.certificateId,
    p_status: parsed.data.decision,
    p_note: parsed.data.note ?? null,
  });
  if (r.error) return json({ error: "Could not save the decision." }, 503);
  return json({ certificate: r.data });
}
