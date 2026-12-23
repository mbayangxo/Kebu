import { beforeEach, describe, expect, it, vi } from "vitest";

const { requireUser, resolveStudioDesignAccess, assertShopProjectAccess, parseCanvasDocument, exportCanvasToPngDataUrl, recalculateReadinessForProject, builderRateLimit, syncCatalogToProductsSections } =
  vi.hoisted(() => ({
    requireUser: vi.fn(),
    resolveStudioDesignAccess: vi.fn(),
    assertShopProjectAccess: vi.fn(),
    parseCanvasDocument: vi.fn(() => ({ pages: [] })),
    exportCanvasToPngDataUrl: vi.fn(() => null),
    recalculateReadinessForProject: vi.fn(),
    builderRateLimit: vi.fn((): Response | null => null),
    syncCatalogToProductsSections: vi.fn(),
  }));

vi.mock("@/lib/create/auth", () => ({ requireUser }));
vi.mock("@/lib/studio/design-access", () => ({ resolveStudioDesignAccess }));
vi.mock("@/lib/shop/shop-project-access", () => ({ assertShopProjectAccess }));
vi.mock("@/lib/studio/canvas-document", () => ({ parseCanvasDocument, exportCanvasToPngDataUrl }));
vi.mock("@/lib/kebu-id/recalculate-hooks", () => ({ recalculateReadinessForProject }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit }));
vi.mock("@/lib/create/sync-catalog-to-sections", () => ({ syncCatalogToProductsSections }));

import { POST } from "@/app/api/create/designs/[id]/export-to-product/route";

const designId = "11111111-1111-4111-8111-111111111111";
const projectId = "22222222-2222-4222-8222-222222222222";
const productId = "33333333-3333-4333-8333-333333333333";
const ownerId = "owner-1";
const editorCollabId = "editor-collab-1";
const businessMemberId = "biz-member-1";

type Row = { data: unknown; error: unknown };

function queryBuilder(result: Row) {
  const builder: Record<string, unknown> = {
    select: () => builder,
    eq: () => builder,
    order: () => builder,
    limit: () => builder,
    insert: () => builder,
    update: () => builder,
    maybeSingle: () => Promise.resolve(result),
    single: () => Promise.resolve(result),
  };
  return builder;
}

/** A fake project_products-scoped client; `responses` is consumed in call order. */
function fakeDb(responses: Row[]) {
  let i = 0;
  return {
    from: (_table: string) => {
      const result = responses[i] ?? responses[responses.length - 1] ?? { data: null, error: null };
      i += 1;
      return queryBuilder(result);
    },
  };
}

function request(body: unknown) {
  return new Request(`https://kebu.test/api/create/designs/${designId}/export-to-product`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as unknown as Parameters<typeof POST>[0];
}

const call = (body: unknown) => POST(request(body), { params: Promise.resolve({ id: designId }) });

const designRow = { id: designId, title: "Shea Butter Poster", design_type: "poster", canvas: {} };

beforeEach(() => {
  vi.clearAllMocks();
  builderRateLimit.mockReturnValue(null);
  requireUser.mockResolvedValue({ supabase: fakeDb([{ data: designRow, error: null }]), user: { id: ownerId, email: "owner@kebu.test" } });
  resolveStudioDesignAccess.mockResolvedValue({ designId, role: "owner", canEdit: true, canShare: true, canDelete: true, ownerId });
  exportCanvasToPngDataUrl.mockReturnValue(null); // server can never render (no DOM) — always falls through to the client-provided imageDataUrl
});

describe("export a Studio design onto a Shop product", () => {
  it("404s when the design doesn't exist or the user has no edit access — never leaks which", async () => {
    resolveStudioDesignAccess.mockResolvedValue(null);
    const res = await call({ projectId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(404);
    expect(assertShopProjectAccess).not.toHaveBeenCalled();
  });

  it("404s a viewer-only collaborator (read access, not edit access)", async () => {
    resolveStudioDesignAccess.mockResolvedValue({ designId, role: "viewer", canEdit: false, canShare: false, canDelete: false, ownerId });
    const res = await call({ projectId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(404);
  });

  it("404s when the project doesn't exist or the user has no Shop access", async () => {
    assertShopProjectAccess.mockResolvedValue(null);
    const res = await call({ projectId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(404);
  });

  it("rejects an invalid body before touching the database", async () => {
    const res = await call({ projectId: "not-a-uuid" });
    expect(res.status).toBe(400);
    expect(resolveStudioDesignAccess).not.toHaveBeenCalled();
  });

  it("400s when no usable image source is available", async () => {
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, business_id: null }, via: "owner", db: fakeDb([]) });
    const res = await call({ projectId }); // no imageDataUrl, and the server-side render always returns null (no DOM)
    expect(res.status).toBe(400);
  });

  it("creates a new product from the design for the owner", async () => {
    const db = fakeDb([
      { data: { sort_order: 2 }, error: null }, // last sort_order lookup
      { data: { id: productId, name: "Shea Butter Poster" }, error: null }, // insert().select().single()
    ]);
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, business_id: "biz-1" }, via: "owner", db });
    const res = await call({ projectId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, productId, productName: "Shea Butter Poster" });
    expect(syncCatalogToProductsSections).toHaveBeenCalledWith(db, projectId);
    expect(recalculateReadinessForProject).toHaveBeenCalled();
  });

  it("updates an existing product's image for the owner", async () => {
    const db = fakeDb([
      { data: { id: productId }, error: null }, // existing product check
      { data: null, error: null }, // update()
    ]);
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, business_id: "biz-1" }, via: "owner", db });
    const res = await call({ projectId, productId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(200);
  });

  it("404s when productId doesn't actually belong to this project's shop", async () => {
    const db = fakeDb([{ data: null, error: null }]); // existing product check misses
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, business_id: "biz-1" }, via: "owner", db });
    const res = await call({ projectId, productId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(404);
  });

  it("the bug fix: an editor collaborator on the design (not its owner) can export it", async () => {
    resolveStudioDesignAccess.mockResolvedValue({ designId, role: "editor", canEdit: true, canShare: false, canDelete: false, ownerId });
    requireUser.mockResolvedValue({ supabase: fakeDb([{ data: designRow, error: null }]), user: { id: editorCollabId, email: "editor@kebu.test" } });
    const db = fakeDb([
      { data: { sort_order: 0 }, error: null },
      { data: { id: productId, name: "Shea Butter Poster" }, error: null },
    ]);
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, business_id: "biz-1" }, via: "owner", db });
    const res = await call({ projectId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(200);
    expect(resolveStudioDesignAccess).toHaveBeenCalledWith(expect.anything(), { designId, userId: editorCollabId });
  });

  it("the bug fix: a non-owner business team member with Shop access can export to their shared shop", async () => {
    requireUser.mockResolvedValue({ supabase: fakeDb([{ data: designRow, error: null }]), user: { id: businessMemberId, email: "member@kebu.test" } });
    const db = fakeDb([
      { data: { sort_order: 0 }, error: null },
      { data: { id: productId, name: "Shea Butter Poster" }, error: null },
    ]);
    // via "member" (not "owner") is exactly what assertShopProjectAccess/dbForProjectAccess return for a
    // non-owner business team member — the service-role `db` is what actually lets the write through,
    // since project_products' own RLS is owner-only.
    assertShopProjectAccess.mockResolvedValue({ project: { id: projectId, business_id: "biz-1" }, via: "member", db });
    const res = await call({ projectId, imageDataUrl: "data:image/png;base64,AA==" });
    expect(res.status).toBe(200);
    expect(assertShopProjectAccess).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ userId: businessMemberId, projectId }));
  });
});
