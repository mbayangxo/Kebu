import { NextResponse } from "next/server";
import { publicSiteRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { digitalProductIds } from "@/lib/shop/checkout-fulfilment";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ subdomain: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public, read-only: which of these products are digital, so checkout only
 * asks for a delivery address when something physical has to travel. The
 * order routes make the same decision again server-side; this is a UX hint.
 */
export async function GET(req: Request, { params }: Params) {
  const limited = publicSiteRateLimit(req);
  if (limited) return limited;
  const { subdomain: raw } = await params;
  const subdomain = raw.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(subdomain) || subdomain.length < 3) {
    return NextResponse.json({ error: "Invalid site address." }, { status: 400 });
  }
  const ids = (new URL(req.url).searchParams.get("products") ?? "")
    .split(",").map((s) => s.trim()).filter((s) => UUID.test(s)).slice(0, 48);
  if (!ids.length) return NextResponse.json({ digital: [] });

  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Service unavailable." }, { status: 503 });
  const { data: live } = await admin
    .from("deployments").select("project_id").eq("subdomain", subdomain).eq("status", "live").maybeSingle();
  if (!live?.project_id) return NextResponse.json({ error: "Site is not live." }, { status: 404 });

  const digital = await digitalProductIds(admin, live.project_id as string, ids);
  return NextResponse.json({ digital: [...digital] }, { headers: { "Cache-Control": "private, max-age=60" } });
}
