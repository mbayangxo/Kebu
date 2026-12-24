import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, loadActiveWorkspaceScope, assertSameOriginMutation, builderRateLimit } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  loadActiveWorkspaceScope: vi.fn(),
  assertSameOriginMutation: vi.fn((): Response | null => null),
  builderRateLimit: vi.fn((): Response | null => null),
}));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope }));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertSameOriginMutation }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));

import { GET, PATCH, POST } from "@/app/api/studio/film/nodes/route";

const userId = "owner-1";
const parentId = "11111111-1111-4111-8111-111111111111";

function get(url: string) {
  return new Request(`https://kebu.test${url}`);
}
function post(body: unknown) {
  return new Request("https://kebu.test/api/studio/film/nodes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}
function patch(body: unknown) {
  return new Request("https://kebu.test/api/studio/film/nodes", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

/** A minimal fake query builder chain matching exactly the calls this route makes.
 * Real supabase-js filter builders are themselves "thenable" — `limit()`/`eq()`/etc.
 * return the SAME chainable object, and `await query` is what actually resolves it —
 * so this fake must support both further chaining *and* being awaited at any point. */
function fakeSupabase(opts: { parentLevel?: string | null; selectRows?: unknown[]; insertResult?: { data: unknown; error: unknown }; updateResult?: { data: unknown; error: unknown } }) {
  return {
    from: (table: string) => {
      if (table !== "studio_production_nodes") throw new Error(`Unexpected table ${table}`);
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: () => builder,
        is: () => builder,
        or: () => builder,
        order: () => builder,
        limit: () => builder,
        insert: () => builder,
        update: () => builder,
        maybeSingle: () => Promise.resolve({ data: opts.parentLevel !== undefined ? (opts.parentLevel ? { level: opts.parentLevel } : null) : (opts.updateResult?.data ?? null), error: opts.updateResult?.error ?? null }),
        single: () => Promise.resolve(opts.insertResult ?? { data: null, error: null }),
        then: (resolve: (v: { data: unknown; error: unknown }) => unknown) => resolve({ data: opts.selectRows ?? [], error: null }),
      };
      return builder;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  assertSameOriginMutation.mockReturnValue(null);
  builderRateLimit.mockReturnValue(null);
  requireUser.mockResolvedValue({ supabase: fakeSupabase({}), user: { id: userId, email: "owner@kebu.test" } });
  loadActiveWorkspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

describe("Film Creative Direction — production hierarchy route", () => {
  it("GET 400s without productionId or parentId", async () => {
    const res = await GET(get("/api/studio/film/nodes"));
    expect(res.status).toBe(400);
  });

  it("GET lists real nodes for a given parent, mapped from the real row shape", async () => {
    const row = { id: "n1", parent_id: parentId, owner_id: userId, business_id: null, level: "scene", title: "Harbour at dusk", order_key: "a", visual_bible: {} };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ selectRows: [row] }), user: { id: userId } });
    const res = await GET(get(`/api/studio/film/nodes?parentId=${parentId}`));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ nodes: [{ id: "n1", parentId, ownerId: userId, businessId: null, level: "scene", title: "Harbour at dusk", orderKey: "a", visualBible: {} }] });
  });

  it("POST rejects a shot whose parent is a season — the real hierarchy-level rule, checked before any write", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ parentLevel: "season" }), user: { id: userId } });
    const res = await POST(post({ parentId, draft: { level: "shot", title: "Illegal shot", orderKey: "a", visualBible: {} } }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/may not be the child/);
  });

  it("POST 404s when the given parent isn't found (or isn't the caller's to edit)", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ parentLevel: null }), user: { id: userId } });
    const res = await POST(post({ parentId, draft: { level: "season", title: "Season 1", orderKey: "a", visualBible: {} } }));
    expect(res.status).toBe(404);
  });

  it("POST creates a real root production with no parent", async () => {
    const row = { id: "p1", parent_id: null, owner_id: userId, business_id: null, level: "production", title: "The Last Crossing", order_key: "a", visual_bible: {} };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ insertResult: { data: row, error: null } }), user: { id: userId } });
    const res = await POST(post({ parentId: null, draft: { level: "production", title: "The Last Crossing", orderKey: "a", visualBible: {} } }));
    expect(res.status).toBe(201);
    expect((await res.json()).node).toMatchObject({ id: "p1", level: "production", title: "The Last Crossing" });
  });

  it("POST 422s cleanly when the insert fails (e.g. RLS/trigger rejection), never fabricating a node", async () => {
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ insertResult: { data: null, error: { message: "denied" } } }), user: { id: userId } });
    const res = await POST(post({ parentId: null, draft: { level: "production", title: "x", orderKey: "a", visualBible: {} } }));
    expect(res.status).toBe(422);
  });

  it("PATCH 400s when nothing is given to update", async () => {
    const res = await PATCH(patch({ id: parentId }));
    expect(res.status).toBe(400);
  });

  it("PATCH updates a real node's Visual Bible override", async () => {
    const row = { id: parentId, parent_id: null, owner_id: userId, business_id: null, level: "production", title: "x", order_key: "a", visual_bible: { lighting: { value: "golden hour", overridden: true } } };
    requireUser.mockResolvedValue({ supabase: fakeSupabase({ updateResult: { data: row, error: null } }), user: { id: userId } });
    const res = await PATCH(patch({ id: parentId, visualBible: { lighting: { value: "golden hour", overridden: true } } }));
    expect(res.status).toBe(200);
    expect((await res.json()).node.visualBible.lighting.value).toBe("golden hour");
  });
});
