import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));
const workspaceScope = vi.hoisted(() => vi.fn());
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope: workspaceScope }));

import { POST as checkBrandKit } from "@/app/api/studio/brand-kit/check/route";

const userId = "11111111-1111-4111-8111-111111111111";
const designId = "22222222-2222-4222-8222-222222222222";
const kitId = "33333333-3333-4333-8333-333333333333";

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.is = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function request(body: unknown) {
  return new Request("https://kebu.test/api/studio/brand-kit/check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const canvas = {
  version: 2, width: 1080, height: 1080, backgroundColor: "#000", layers: [],
  pages: [{
    id: "p1", name: "Page 1", width: 1080, height: 1080, backgroundColor: "#000",
    layers: [{ id: "l1", type: "rect", name: "Box", x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, locked: false, fill: "#00FF00" }],
  }],
};

const designRow = { id: designId, design_type: "instagram_post", canvas };
const kitRow = {
  id: kitId, owner_id: userId, business_id: null, name: "Kit",
  logo_url: "", primary_color: "#0F0D33", accent_color: "#E05A2B",
  background_color: "#FAFAF8", text_color: "#0F0D33",
  font_display: "Fraunces", font_body: "system-ui",
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  workspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

function fromFor(design: typeof designRow | null, kit: typeof kitRow | null, ownerId: string) {
  let createDesignsSelectCalls = 0;
  return vi.fn((table: string) => {
    if (table === "studio_design_collaborators") return chain({ data: null, error: null });
    if (table === "business_brand_kits") return chain({ data: kit, error: null });
    if (table === "create_designs") {
      return {
        select: vi.fn(() => ({
          eq: vi.fn(() => ({
            maybeSingle: vi.fn(() => {
              createDesignsSelectCalls += 1;
              if (!design) return Promise.resolve({ data: null, error: null });
              return Promise.resolve({
                data: createDesignsSelectCalls === 1 ? { id: design.id, owner_id: ownerId } : design,
                error: null,
              });
            }),
          })),
        })),
      };
    }
    return chain({ data: null, error: null });
  });
}

describe("POST /api/studio/brand-kit/check", () => {
  it("returns a real violation report comparing the design's layers to the kit's approved colors", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(designRow, kitRow, userId) } });
    const res = await checkBrandKit(request({ designId, brandKitId: kitId }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.report.compliant).toBe(false);
    expect(body.report.violations).toHaveLength(1);
    expect(body.report.violations[0]).toMatchObject({ layerId: "l1", field: "fill", value: "#00FF00" });
  });

  it("404s when the design isn't visible to this user", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(null, kitRow, userId) } });
    const res = await checkBrandKit(request({ designId, brandKitId: kitId }));
    expect(res.status).toBe(404);
  });

  it("404s when the brand kit isn't visible in the active workspace", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(designRow, null, userId) } });
    const res = await checkBrandKit(request({ designId, brandKitId: kitId }));
    expect(res.status).toBe(404);
  });

  it("400s on a malformed payload", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(designRow, kitRow, userId) } });
    const res = await checkBrandKit(request({ designId: "not-a-uuid", brandKitId: kitId }));
    expect(res.status).toBe(400);
  });
});
