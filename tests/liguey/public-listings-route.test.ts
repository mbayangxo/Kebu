import { beforeEach, describe, expect, it, vi } from "vitest";
const service = vi.hoisted(() => vi.fn());
const reviews = vi.hoisted(() => vi.fn());
vi.mock("@/lib/liguey/employer-safety", () => ({
  reviewedEmployerIds: reviews,
}));
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: service }));
vi.mock("@/lib/api-guard", () => ({ publicSiteRateLimit: () => null }));
import { GET } from "@/app/api/public/liguey/listings/route";

const businessId = "11111111-1111-4111-8111-111111111111";
const listingRow = {
  id: "l1",
  business_id: businessId,
  public_id: "job_abc",
  title: "Translator",
  employment_type: "contract",
  location_type: "remote",
  location: "",
  country_code: "SN",
  city: "Dakar",
  pay_label: "2,000 XOF/day",
  photo_url: "https://cdn.test/photo.jpg",
  updated_at: "2026-10-16T00:00:00.000Z",
};

function setup(opts: { listResult?: { data: unknown; error: unknown } } = {}) {
  const result = opts.listResult ?? { data: [listingRow], error: null };
  // Mirrors postgrest-js: the builder stays chainable (.eq/.order/.limit all
  // return itself) and is also directly thenable/awaitable at any point,
  // since the real route conditionally chains more .eq() calls AFTER
  // .limit(100) and then awaits the whole thing.
  const query: Record<string, unknown> & {
    then: (resolve: (value: unknown) => void) => void;
  } = {
    then: (resolve: (value: unknown) => void) => resolve(result),
  } as never;
  query.select = vi.fn().mockReturnValue(query);
  query.eq = vi.fn().mockReturnValue(query);
  query.ilike = vi.fn().mockReturnValue(query);
  query.order = vi.fn().mockReturnValue(query);
  query.limit = vi.fn().mockReturnValue(query);
  const businessesIn = vi
    .fn()
    .mockResolvedValue({
      data: [
        { id: businessId, legal_name: "Legal Co", trading_name: "Trade Co", category: "Education" },
      ],
      error: null,
    });
  const from = vi.fn((table: string) => {
    if (table === "job_listings") return query;
    if (table === "businesses")
      return { select: vi.fn().mockReturnThis(), in: businessesIn };
    throw new Error("unexpected table " + table);
  });
  service.mockReturnValue({ from });
  return { query };
}

beforeEach(() => {
  vi.clearAllMocks();
  reviews.mockResolvedValue({ ids: new Set([businessId]), error: null });
});

const request = (search = "") =>
  new Request("https://kebu.test/api/public/liguey/listings" + search);

describe("Public Liguey listings route", () => {
  it("returns published listings with the employer's display name", async () => {
    setup();
    const response = await GET(request());
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.listings[0]).toMatchObject({
      publicId: "job_abc",
      title: "Translator",
      employerName: "Trade Co",
      countryCode: "SN",
      city: "Dakar",
      industry: "Education",
      payLabel: "2,000 XOF/day",
      photoUrl: "https://cdn.test/photo.jpg",
    });
    expect(body.availableFilters).toEqual({ countries: ["SN"], industries: ["Education"] });
  });

  it("filters by employment type when provided", async () => {
    const { query } = setup();
    await GET(request("?employmentType=contract"));
    expect(query.eq).toHaveBeenCalledWith("employment_type", "contract");
  });

  it("filters by country at the database level when a valid 2-letter code is given", async () => {
    const { query } = setup();
    await GET(request("?country=sn"));
    expect(query.eq).toHaveBeenCalledWith("country_code", "SN");
  });

  it("ignores a malformed country filter rather than erroring", async () => {
    const { query } = setup();
    await GET(request("?country=Senegal"));
    expect(query.eq).not.toHaveBeenCalledWith("country_code", expect.anything());
  });

  it("filters by city at the database level (case-insensitive partial match)", async () => {
    const { query } = setup();
    await GET(request("?city=dak"));
    expect(query.ilike).toHaveBeenCalledWith("city", "%dak%");
  });

  it("filters by industry (the hiring business's own category) in application code", async () => {
    setup();
    const matching = await GET(request("?industry=Education"));
    expect((await matching.json()).listings).toHaveLength(1);
    const nonMatching = await GET(request("?industry=Logistics"));
    expect((await nonMatching.json()).listings).toEqual([]);
  });

  it("availableFilters reflects every published+reviewed listing, not the filtered subset", async () => {
    setup();
    const response = await GET(request("?industry=Logistics"));
    const body = await response.json();
    expect(body.listings).toEqual([]);
    expect(body.availableFilters).toEqual({ countries: ["SN"], industries: ["Education"] });
  });

  it("returns 503 when the service client is unavailable", async () => {
    service.mockReturnValue(null);
    const response = await GET(request());
    expect(response.status).toBe(503);
  });

  it("returns an empty list rather than erroring when there are no published listings", async () => {
    setup({ listResult: { data: [], error: null } });
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect((await response.json()).listings).toEqual([]);
  });
});

it("does not expose jobs from an unreviewed employer", async () => {
  setup();
  reviews.mockResolvedValue({ ids: new Set(), error: null });
  const r = await GET(request());
  expect((await r.json()).listings).toEqual([]);
});
it("fails closed when employer review storage is unavailable", async () => {
  setup();
  reviews.mockResolvedValue({ ids: new Set(), error: { message: "missing" } });
  const r = await GET(request());
  expect(r.status).toBe(503);
});
