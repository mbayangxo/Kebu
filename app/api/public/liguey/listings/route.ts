import { reviewedEmployerIds } from "@/lib/liguey/employer-safety";
import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/opportunity/admin";
import { publicSiteRateLimit } from "@/lib/api-guard";

export const dynamic = "force-dynamic";

/**
 * Real work discovery (K066 acceptance case 2) — published listings only,
 * via the service-role client with an explicit status filter in
 * application code, mirroring app/api/public/events/[publicId]/route.ts.
 * No business_* table has ever had an anon RLS policy opening it to the
 * public (confirmed during acceptance case 4); this is that same, already-
 * established pattern, not a new one. No invented listings — if there are
 * genuinely zero published listings, this returns an empty array.
 */
export async function GET(req: Request) {
  const limited = publicSiteRateLimit(req);
  if (limited) return limited;

  const admin = createServiceClient();
  if (!admin)
    return NextResponse.json(
      { error: "Service unavailable." },
      { status: 503 },
    );

  const url = new URL(req.url);
  const employmentType = url.searchParams.get("employmentType");
  const locationType = url.searchParams.get("locationType");
  const country = url.searchParams.get("country")?.trim().toUpperCase() || null;
  const city = url.searchParams.get("city")?.trim() || null;
  const industry = url.searchParams.get("industry")?.trim() || null;

  let query = admin
    .from("job_listings")
    .select(
      "id, business_id, public_id, title, employment_type, location_type, location, country_code, city, pay_label, photo_url, updated_at",
    )
    .eq("status", "published")
    .order("updated_at", { ascending: false })
    .limit(100);
  if (employmentType) query = query.eq("employment_type", employmentType);
  if (locationType) query = query.eq("location_type", locationType);
  if (country && /^[A-Z]{2}$/.test(country)) query = query.eq("country_code", country);
  if (city) query = query.ilike("city", `%${city}%`);

  const { data: listings, error } = await query;
  if (error)
    return NextResponse.json(
      { error: "Could not load listings." },
      { status: 503 },
    );

  const businessIds = [
    ...new Set((listings ?? []).map((listing) => listing.business_id)),
  ];
  const approved = await reviewedEmployerIds(admin, businessIds);
  if (approved.error)
    return NextResponse.json(
      { error: "Employer reviews are unavailable. Please retry." },
      { status: 503 },
    );
  let businesses: {
    id: string;
    legal_name: string;
    trading_name: string | null;
    category: string | null;
  }[] = [];
  if (businessIds.length) {
    const { data } = await admin
      .from("businesses")
      .select("id, legal_name, trading_name, category")
      .in("id", businessIds);
    businesses = data ?? [];
  }
  const businessById = new Map(businesses.map((business) => [business.id, business]));

  // Industry/category comes from the hiring business's own existing
  // category (confirmed present on the live businesses table before
  // adding this) rather than a second, separately-maintained tag on every
  // listing — a founder already set this once for their business.
  const visible = (listings ?? [])
    .filter((listing) => approved.ids.has(listing.business_id))
    .filter((listing) => !industry || businessById.get(listing.business_id)?.category === industry);

  // Real facet options, derived from every currently published+reviewed
  // listing regardless of the filters just applied — so narrowing one
  // filter never makes the others' choices disappear.
  const allVisibleIds = (listings ?? []).filter((listing) => approved.ids.has(listing.business_id));
  const countries = [...new Set(allVisibleIds.map((listing) => listing.country_code).filter((value): value is string => Boolean(value)))].sort();
  const industries = [...new Set(allVisibleIds.map((listing) => businessById.get(listing.business_id)?.category).filter((value): value is string => Boolean(value)))].sort();

  return NextResponse.json({
    listings: visible.map((listing) => {
      const business = businessById.get(listing.business_id);
      return {
        publicId: listing.public_id,
        title: listing.title,
        employmentType: listing.employment_type,
        locationType: listing.location_type,
        location: listing.location,
        countryCode: listing.country_code,
        city: listing.city,
        industry: business?.category ?? null,
        payLabel: listing.pay_label,
        photoUrl: listing.photo_url,
        employerName: business?.trading_name || business?.legal_name || "Kebu business",
        updatedAt: listing.updated_at,
      };
    }),
    availableFilters: { countries, industries },
  });
}
