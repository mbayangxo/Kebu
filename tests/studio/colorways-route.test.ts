import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));

import { POST as applyColorways } from "@/app/api/create/designs/[id]/colorways/route";

const userId = "11111111-1111-4111-8111-111111111111";
const designId = "22222222-2222-4222-8222-222222222222";

function request(body: unknown) {
  return new Request(`https://kebu.test/api/create/designs/${designId}/colorways`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.update = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.single = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

const canvas = {
  version: 2, width: 1080, height: 1080, backgroundColor: "#000", layers: [],
  pages: [{
    id: "p1", name: "Jacket", width: 1080, height: 1080, backgroundColor: "#000",
    layers: [{ id: "body", type: "rect", name: "Body", x: 0, y: 0, width: 100, height: 100, rotation: 0, opacity: 1, locked: false, fill: "#FF0000" }],
  }],
};

let lastUpdatePayload: Record<string, unknown> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  lastUpdatePayload = null;
});

function fromFor(ownerId: string, collaboratorRole: "editor" | "viewer" | null = null) {
  let createDesignsSelectCalls = 0;
  return vi.fn((table: string) => {
    if (table === "studio_design_collaborators") {
      return chain({ data: collaboratorRole ? { role: collaboratorRole, status: "active" } : null, error: null });
    }
    if (table !== "create_designs") return chain({ data: null, error: null });
    return {
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          maybeSingle: vi.fn(() => {
            createDesignsSelectCalls += 1;
            return Promise.resolve({
              data: createDesignsSelectCalls === 1 ? { id: designId, owner_id: ownerId } : { id: designId, design_type: "poster", canvas },
              error: null,
            });
          }),
        })),
      })),
      update: vi.fn((payload: Record<string, unknown>) => {
        lastUpdatePayload = payload;
        return {
          eq: vi.fn(() => ({
            select: vi.fn(() => ({
              single: vi.fn(() =>
                Promise.resolve({ data: { id: designId, title: "Jacket design", design_type: "poster", canvas: payload.canvas, updated_at: "2026-12-24T00:00:00Z" }, error: null }),
              ),
            })),
          })),
        };
      }),
    };
  });
}

describe("POST /api/create/designs/[id]/colorways", () => {
  it("appends real colorway pages to the SAME design (never a new design row)", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(userId) } });
    const res = await applyColorways(
      request({ pageId: "p1", layerIds: ["body"], swatches: [{ name: "Forest", color: "#1B4332" }, { name: "Sand", color: "#C2A878" }] }),
      { params: Promise.resolve({ id: designId }) },
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.design.id).toBe(designId);
    expect(body.appended).toBe(2);
    expect(body.requested).toBe(2);
    const pages = (lastUpdatePayload?.canvas as { pages: { name: string }[] }).pages;
    expect(pages).toHaveLength(3); // the original page + 2 colorway pages
    expect(pages[1]?.name).toBe("Jacket — Forest");
    expect(pages[2]?.name).toBe("Jacket — Sand");
  });

  it("404s when the design isn't visible to this user", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: vi.fn(() => chain({ data: null, error: null })) } });
    const res = await applyColorways(request({ pageId: "p1", layerIds: ["body"], swatches: [{ name: "A", color: "#111" }] }), {
      params: Promise.resolve({ id: designId }),
    });
    expect(res.status).toBe(404);
  });

  it("403s for a view-only collaborator — colorways mutate the design, so edit access is required", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor("someone-else", "viewer") } });
    const res = await applyColorways(request({ pageId: "p1", layerIds: ["body"], swatches: [{ name: "A", color: "#111" }] }), {
      params: Promise.resolve({ id: designId }),
    });
    expect(res.status).toBe(403);
  });

  it("400s when no swatches are given", async () => {
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from: fromFor(userId) } });
    const res = await applyColorways(request({ pageId: "p1", layerIds: ["body"], swatches: [] }), {
      params: Promise.resolve({ id: designId }),
    });
    expect(res.status).toBe(400);
  });
});
