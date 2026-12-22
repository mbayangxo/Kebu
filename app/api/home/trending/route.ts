import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { requireUser } from "@/lib/create/auth";
import { createServiceClient } from "@/lib/opportunity/admin";
import { loadKebuToday, emptyKebuTodaySummary, type KebuTodaySummary } from "@/lib/home/kebu-today";

export const dynamic = "force-dynamic";

/**
 * Platform-wide, cross-tenant "new on Kebu today" / trending data for every
 * signed-in dashboard — never user-scoped, so one short-lived cache serves
 * every caller instead of re-scanning projects/job_listings/opportunities
 * on each dashboard load. Real rows only; see lib/home/kebu-today.ts.
 */
const loadCachedTrending = unstable_cache(
  async (): Promise<KebuTodaySummary> => {
    const admin = createServiceClient();
    if (!admin) return emptyKebuTodaySummary();
    return loadKebuToday(admin);
  },
  ["home-kebu-today-trending"],
  { revalidate: 180 },
);

export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  const trending = await loadCachedTrending();
  return NextResponse.json({ trending });
}
