import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { assertAdminCookie } from "@/lib/admin/assert-admin-cookie";
import { buildRequestIntelligenceReport, type RequestIntelligenceWindow } from "@/lib/platform/request-intelligence";

export const dynamic = "force-dynamic";

/** Request Intelligence — real attribution over existing logged signals. See lib/platform/request-intelligence.ts. */
export async function GET(req: Request) {
  if (!(await assertAdminCookie(req))) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const supabase = createServiceClient();
  if (!supabase) {
    return NextResponse.json({ error: "Service client not configured." }, { status: 503 });
  }

  const url = new URL(req.url);
  const windowParam = url.searchParams.get("window");
  const window: RequestIntelligenceWindow =
    windowParam === "24h" || windowParam === "30d" ? windowParam : "7d";

  const report = await buildRequestIntelligenceReport(supabase, window);
  return NextResponse.json(report);
}
