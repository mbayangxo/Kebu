/**
 * Regression tests for the collaborator-access fix on the Shop/commerce
 * `app/api/projects/[id]/**` sub-routes.
 *
 * Context: `assertProjectEditorAccess` / `assertShopProjectAccess`
 * (lib/create/project-access.ts, lib/shop/shop-project-access.ts) already correctly
 * resolve a `project_members` seat, but until this change a large set of Shop
 * sub-routes bypassed them entirely and gated on a literal
 * `.eq("owner_id", user.id)` check — denying a real, active collaborator (added
 * through the real invite flow) even though the Builder itself already let them
 * edit the site.
 *
 * This file proves, through the real route handlers (not a reimplementation of
 * their logic), for one representative route at each minimumRole tier used across
 * the fixed routes:
 *   - `discounts` (GET)         — minimumRole "editor" (via assertShopProjectAccess, the
 *                                  default used by the large majority of fixed routes)
 *   - `versions` (GET)          — minimumRole "viewer" (a read-only GET, lowered the same
 *                                  way app/api/projects/[id]/route.ts's own GET is)
 *   - `payment-adapters` (GET)  — minimumRole "admin" (a deliberately tightened route —
 *                                  reveals live payment-processor configuration)
 *
 * Matrix per route: owner / admin collaborator / editor collaborator / viewer
 * collaborator / non-member — proving both that access now WORKS at the right
 * role, and that it still correctly DENIES a collaborator whose seat is below the
 * route's minimum, and a non-member entirely.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const ADMIN_ID = "33333333-3333-4333-8333-333333333333";
const EDITOR_ID = "44444444-4444-4444-8444-444444444444";
const VIEWER_ID = "55555555-5555-4555-8555-555555555555";
const STRANGER_ID = "66666666-6666-4666-8666-666666666666";

type Row = Record<string, unknown>;

/**
 * A minimal chainable Supabase-shaped client. `.eq()` genuinely filters the seeded
 * rows for the table it was called against (as real Postgres/PostgREST does) —
 * this matters here specifically because assertProjectEditorAccess's owner-path
 * query chains TWO `.eq()` calls (`id`, then `owner_id`): a mock that ignores
 * filters would make every caller look like the owner, hiding exactly the bug
 * this fix addresses.
 */
function makeChainableClient(tables: Record<string, Row[]>): SupabaseClient {
  function builder(table: string) {
    let rows = [...(tables[table] ?? [])];
    const api = {
      select: (_cols?: string) => api,
      eq(col: string, val: unknown) {
        rows = rows.filter((r) => r[col] === val);
        return api;
      },
      order: () => api,
      limit: () => api,
      insert(row: Row | Row[]) {
        const toInsert = (Array.isArray(row) ? row : [row]).map((r) => ({
          id: `generated-${Math.random().toString(36).slice(2, 10)}`,
          created_at: new Date().toISOString(),
          uses_count: 0,
          ...r,
        }));
        tables[table] = [...(tables[table] ?? []), ...toInsert];
        rows = toInsert;
        return api;
      },
      single: async () => ({ data: rows[0] ?? null, error: null }),
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      then(resolve: any) {
        resolve({ data: rows, error: null });
        return Promise.resolve();
      },
    };
    return api;
  }
  return { from: builder } as unknown as SupabaseClient;
}

function seedTables(opts: { memberRole?: "admin" | "editor" | "viewer"; memberId?: string } = {}) {
  const tables: Record<string, Row[]> = {
    projects: [{ id: PROJECT_ID, owner_id: OWNER_ID, title: "Collab Shop", subdomain: "collab-shop", business_id: null }],
    project_members: [],
    shop_discount_codes: [
      { id: "d1", project_id: PROJECT_ID, code: "SAVE10", percent_off: 10, is_active: true, max_uses: null, uses_count: 0, campaign_id: null, note: null, starts_at: null, ends_at: null, created_at: "2026-01-01" },
    ],
    website_versions: [
      { id: "v1", version_number: 1, label: "Initial", created_at: "2026-01-01", created_by: OWNER_ID, project_id: PROJECT_ID },
    ],
  };
  if (opts.memberRole && opts.memberId) {
    tables.project_members = [{ project_id: PROJECT_ID, user_id: opts.memberId, role: opts.memberRole }];
  }
  return tables;
}

const h = vi.hoisted(() => ({ requireUser: vi.fn(), serviceClient: vi.fn() }));

vi.mock("@/lib/create/auth", () => ({
  requireUser: (...args: unknown[]) => h.requireUser(...args),
  logCreate: vi.fn(),
}));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));
vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: (...args: unknown[]) => h.serviceClient(...args),
}));

import { GET as getDiscounts, POST as postDiscount } from "@/app/api/projects/[id]/discounts/route";
import { GET as getVersions } from "@/app/api/projects/[id]/versions/route";
import { GET as getPaymentAdapters } from "@/app/api/projects/[id]/payment-adapters/route";

const params = () => ({ params: Promise.resolve({ id: PROJECT_ID }) });
const req = () => new Request(`https://kebu.test/api/projects/${PROJECT_ID}/discounts`);
const postReq = (body: unknown) =>
  new Request(`https://kebu.test/api/projects/${PROJECT_ID}/discounts`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

function authAs(userId: string, userClient: SupabaseClient) {
  h.requireUser.mockResolvedValue({ supabase: userClient, user: { id: userId, email: `${userId}@kebu.test` } });
}

describe("Shop sub-route collaborator access (real route handlers)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  function setup(opts: { memberRole?: "admin" | "editor" | "viewer"; memberId?: string }) {
    const tables = seedTables(opts);
    const userClient = makeChainableClient(tables);
    const serviceClient = makeChainableClient(tables);
    h.serviceClient.mockReturnValue(serviceClient);
    return { userClient };
  }

  // ---- discounts (editor minimum, via assertShopProjectAccess) ----

  it("discounts: owner gets 200", async () => {
    const { userClient } = setup({});
    authAs(OWNER_ID, userClient);
    const res = await getDiscounts(req(), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.discounts).toHaveLength(1);
  });

  it("discounts: an admin collaborator gets 200 (admin satisfies editor minimum)", async () => {
    const { userClient } = setup({ memberRole: "admin", memberId: ADMIN_ID });
    authAs(ADMIN_ID, userClient);
    const res = await getDiscounts(req(), params());
    expect(res.status).toBe(200);
  });

  it("discounts: an editor collaborator gets 200 — the exact bug this fix closes", async () => {
    const { userClient } = setup({ memberRole: "editor", memberId: EDITOR_ID });
    authAs(EDITOR_ID, userClient);
    const res = await getDiscounts(req(), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.discounts).toHaveLength(1);
  });

  it("discounts: a viewer-only collaborator is denied — below the route's editor minimum", async () => {
    const { userClient } = setup({ memberRole: "viewer", memberId: VIEWER_ID });
    authAs(VIEWER_ID, userClient);
    const res = await getDiscounts(req(), params());
    expect(res.status).toBe(404);
  });

  it("discounts: a non-member is denied entirely", async () => {
    const { userClient } = setup({});
    authAs(STRANGER_ID, userClient);
    const res = await getDiscounts(req(), params());
    expect(res.status).toBe(404);
  });

  it("discounts: an editor collaborator can actually CREATE a discount — the write path, not only reads, now works through the service-role db the fix wires through", async () => {
    const { userClient } = setup({ memberRole: "editor", memberId: EDITOR_ID });
    authAs(EDITOR_ID, userClient);
    const res = await postDiscount(postReq({ code: "EDITOR20", percentOff: 20 }), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.discount).toMatchObject({ code: "EDITOR20", percent_off: 20, project_id: PROJECT_ID });
  });

  it("discounts: a viewer-only collaborator cannot create a discount", async () => {
    const { userClient } = setup({ memberRole: "viewer", memberId: VIEWER_ID });
    authAs(VIEWER_ID, userClient);
    const res = await postDiscount(postReq({ code: "VIEWERBAD", percentOff: 20 }), params());
    expect(res.status).toBe(404);
  });

  // ---- versions (viewer minimum) ----

  it("versions: a viewer-only collaborator gets 200 — read-only routes are lowered to viewer", async () => {
    const { userClient } = setup({ memberRole: "viewer", memberId: VIEWER_ID });
    authAs(VIEWER_ID, userClient);
    const res = await getVersions(req(), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.versions).toHaveLength(1);
  });

  it("versions: a non-member is denied", async () => {
    const { userClient } = setup({});
    authAs(STRANGER_ID, userClient);
    const res = await getVersions(req(), params());
    expect(res.status).toBe(404);
  });

  // ---- payment-adapters (admin minimum — deliberately tightened) ----

  it("payment-adapters: owner gets 200", async () => {
    const { userClient } = setup({});
    authAs(OWNER_ID, userClient);
    const res = await getPaymentAdapters(req(), params());
    expect(res.status).toBe(200);
  });

  it("payment-adapters: an admin collaborator gets 200", async () => {
    const { userClient } = setup({ memberRole: "admin", memberId: ADMIN_ID });
    authAs(ADMIN_ID, userClient);
    const res = await getPaymentAdapters(req(), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.adapters).toBeDefined();
  });

  it("payment-adapters: an editor collaborator is denied — below the route's admin minimum", async () => {
    const { userClient } = setup({ memberRole: "editor", memberId: EDITOR_ID });
    authAs(EDITOR_ID, userClient);
    const res = await getPaymentAdapters(req(), params());
    expect(res.status).toBe(404);
  });

  it("payment-adapters: a viewer collaborator is denied", async () => {
    const { userClient } = setup({ memberRole: "viewer", memberId: VIEWER_ID });
    authAs(VIEWER_ID, userClient);
    const res = await getPaymentAdapters(req(), params());
    expect(res.status).toBe(404);
  });

  it("payment-adapters: a non-member is denied", async () => {
    const { userClient } = setup({});
    authAs(STRANGER_ID, userClient);
    const res = await getPaymentAdapters(req(), params());
    expect(res.status).toBe(404);
  });
});
