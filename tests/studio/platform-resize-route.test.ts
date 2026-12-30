import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));

import { POST as retargetDesign } from "@/app/api/create/designs/[id]/retarget/route";

const userId = "11111111-1111-4111-8111-111111111111";
const strangerId = "99999999-9999-4999-8999-999999999999";
const designId = "22222222-2222-4222-8222-222222222222";

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.insert = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.single = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function request(body: unknown) {
  return new Request(`https://kebu.test/api/create/designs/${designId}/retarget`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const square = {
  version: 2,
  width: 1080,
  height: 1080,
  backgroundColor: "#000",
  layers: [],
  pages: [
    {
      id: "p1",
      name: "Page 1",
      width: 1080,
      height: 1080,
      backgroundColor: "#000",
      layers: [
        { id: "l1", type: "rect", name: "Logo", x: 440, y: 440, width: 200, height: 200, rotation: 0, opacity: 1, locked: false },
      ],
    },
  ],
};

const sourceRow: { id: string; title: string; design_type: string; canvas: typeof square; business_id: string | null } = {
  id: designId, title: "Sale post", design_type: "instagram_post", canvas: square, business_id: null,
};
const businessId = "33333333-3333-4333-8333-333333333333";
const sourceRowWithBusiness = { ...sourceRow, business_id: businessId };

let lastInsertPayload: Record<string, unknown> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  lastInsertPayload = null;
  auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(sourceRow, userId, null) } });
});

/** One shared `create_designs` table instance across both `.from()` calls in a request
 * (resolveStudioDesignAccess's lookup, the route's own re-select, then the insert), plus a
 * `studio_design_collaborators` lookup for the non-owner-editor path. */
function fromFor(row: typeof sourceRow | null, ownerId: string, collaboratorRole: "editor" | "viewer" | null) {
  let selectCalls = 0;
  return vi.fn((table: string) => {
    if (table === "studio_design_collaborators") {
      return chain({ data: collaboratorRole ? { role: collaboratorRole, status: "active" } : null, error: null });
    }
    if (table !== "create_designs") return chain({ data: null, error: null });
    return {
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(() => {
            selectCalls += 1;
            if (!row) return Promise.resolve({ data: null, error: null });
            // design-access's own narrow select (id, owner_id) first, then the route's full select.
            return Promise.resolve({ data: selectCalls === 1 ? { id: row.id, owner_id: ownerId } : row, error: null });
          }),
        })),
      })),
      insert: vi.fn((payload: Record<string, unknown>) => {
        lastInsertPayload = payload;
        return {
          select: vi.fn(() => ({
            single: vi.fn(() =>
              Promise.resolve({
                data: { id: "new-design-1", ...payload, created_at: "2026-12-24T00:00:00Z", updated_at: "2026-12-24T00:00:00Z" },
                error: null,
              }),
            ),
          })),
        };
      }),
    };
  });
}

describe("POST /api/create/designs/[id]/retarget", () => {
  it("retargets the design onto a new platform format into a brand-new owned design, leaving the source untouched", async () => {
    const res = await retargetDesign(request({ targetDesignType: "instagram_story" }), { params: Promise.resolve({ id: designId }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.design.id).toBe("new-design-1");
    expect(body.design.design_type).toBe("instagram_story");
    expect(body.design.canvas.width).toBe(1080);
    expect(body.design.canvas.height).toBe(1920);
    expect(body.design.canvas.pages[0].layers[0].width).toBeCloseTo(200 * (1920 / 1080), 3);
    expect(body.design.title).toContain("Instagram story");
  });

  it("404s when the design isn't visible to this user", async () => {
    auth.mockResolvedValue({ user: { id: strangerId }, supabase: { from: fromFor(null, userId, null) } });
    const res = await retargetDesign(request({ targetDesignType: "instagram_story" }), { params: Promise.resolve({ id: designId }) });
    expect(res.status).toBe(404);
  });

  it("400s on an unknown or missing target design type", async () => {
    const res = await retargetDesign(request({ targetDesignType: "not_a_real_platform" }), { params: Promise.resolve({ id: designId }) });
    expect(res.status).toBe(400);
  });

  it("the owner's resized copy carries the source's business_id forward", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(sourceRowWithBusiness, userId, null) } });
    const res = await retargetDesign(request({ targetDesignType: "instagram_story" }), { params: Promise.resolve({ id: designId }) });
    expect(res.status).toBe(200);
    expect(lastInsertPayload?.business_id).toBe(businessId);
  });

  it("a non-owner editor's resized copy never carries over the source's business_id", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(sourceRowWithBusiness, "the-actual-owner", "editor") } });
    const res = await retargetDesign(request({ targetDesignType: "instagram_story" }), { params: Promise.resolve({ id: designId }) });
    expect(res.status).toBe(200);
    expect(lastInsertPayload?.business_id).toBeNull();
    expect(lastInsertPayload?.owner_id).toBe(userId);
  });
});
