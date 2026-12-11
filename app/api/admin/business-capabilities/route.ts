import { NextResponse } from "next/server";
import { z } from "zod";
import { assertAdminCookie, assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { createServiceClient } from "@/lib/opportunity/admin";
import { CAPABILITY_KEYS } from "@/lib/entitlements/business-capabilities";

const json = (data: unknown, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

const capabilityParam = z.enum(CAPABILITY_KEYS);
const decisionSchema = z.object({
  businessId: z.uuid(),
  capability: capabilityParam,
  decision: z.enum(["active", "suspended", "denied"]),
  note: z.string().trim().min(1).max(2000).optional(),
});

/**
 * Admin review for business_capabilities (Food & Manufacturing Capabilities
 * Plan, Slice 0, §3) — the only way a capability ever becomes 'active'.
 * Same Kebu Record admin-cookie gate and shape as
 * app/api/admin/employer-reviews/route.ts; the actual write goes through the
 * service-role-only grant_business_capability() RPC
 * (supabase/migrations/20261204000100_business_capabilities.sql), never a
 * direct table write — that RPC is the only place eligibility is enforced
 * for an 'active' decision.
 */
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) return json({ error: "Kebu Record sign-in required." }, 401);
  const url = new URL(req.url);
  const parsedCapability = capabilityParam.safeParse(url.searchParams.get("capability") ?? "inventory_lots");
  if (!parsedCapability.success) return json({ error: "Unknown capability." }, 400);
  const capability = parsedCapability.data;

  const db = createServiceClient();
  if (!db) return json({ error: "Review service unavailable." }, 503);

  const businesses = await db
    .from("businesses")
    .select("id,legal_name,trading_name,category")
    .in("category", ["food", "manufacturing", "agriculture", "health"])
    .order("legal_name")
    .limit(500);
  if (businesses.error) return json({ error: "Could not load eligible businesses." }, 503);

  const ids = businesses.data.map((b) => b.id);
  const grants = ids.length
    ? await db.from("business_capabilities").select("business_id,status,reviewed_note,reviewed_at,updated_at").eq("capability_key", capability).in("business_id", ids)
    : { data: [], error: null };
  if (grants.error) return json({ error: "Could not load capability decisions." }, 503);
  const byBusiness = new Map(grants.data.map((g) => [g.business_id, g]));

  return json({
    capability,
    businesses: businesses.data.map((b) => ({
      id: b.id,
      name: b.trading_name || b.legal_name,
      category: b.category,
      status: byBusiness.get(b.id)?.status ?? "none",
      reviewedNote: byBusiness.get(b.id)?.reviewed_note ?? null,
      updatedAt: byBusiness.get(b.id)?.updated_at ?? null,
    })),
  });
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req);
  if (blocked) return blocked;
  if (!(await assertAdminCookie(req))) return json({ error: "Kebu Record sign-in required." }, 401);
  const parsed = decisionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Choose a business, capability and decision." }, 400);
  const db = createServiceClient();
  if (!db) return json({ error: "Review service unavailable." }, 503);

  const r = await db.rpc("grant_business_capability", {
    p_business: parsed.data.businessId,
    p_capability: parsed.data.capability,
    p_status: parsed.data.decision,
    p_note: parsed.data.note ?? null,
  });
  if (r.error?.code === "42501") return json({ error: "This business is not eligible for this capability." }, 409);
  if (r.error) return json({ error: "Could not save the decision." }, 503);
  return json({ grant: r.data });
}
