import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));
const workspaceScope = vi.hoisted(() => vi.fn());
vi.mock("@/lib/account/server-workspace", () => ({ loadActiveWorkspaceScope: workspaceScope }));

import { GET as listGet, POST as createPost } from "@/app/api/studio/sticker-collections/route";
import { GET as oneGet, PATCH as onePatch, DELETE as oneDelete } from "@/app/api/studio/sticker-collections/[id]/route";

const userId = "11111111-1111-4111-8111-111111111111";
const collectionId = "22222222-2222-4222-8222-222222222222";
const collectionRow = {
  id: collectionId, owner_id: userId, business_id: null, name: "My stickers",
  items: [{ id: "a1", spec: { faceShape: "circle", eyes: "happy", mouth: "smile", blush: false, accessory: "none", baseColor: "#FFD43B", accentColor: "#2B2118" }, animation: "none", label: "" }],
  created_at: "2026-12-21T00:00:00Z", updated_at: "2026-12-21T00:00:00Z",
};

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.is = vi.fn(self);
  builder.order = vi.fn(self);
  builder.insert = vi.fn(self);
  builder.update = vi.fn(self);
  builder.delete = vi.fn(self);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.single = vi.fn().mockResolvedValue(result);
  builder.then = (resolve: (v: unknown) => unknown) => resolve(result);
  return builder;
}

function request(url: string, method: string, body?: unknown) {
  return new Request(url, { method, headers: { "Content-Type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
const ctx = { params: Promise.resolve({ id: collectionId }) };

beforeEach(() => {
  vi.clearAllMocks();
  workspaceScope.mockResolvedValue({ mode: "personal", activeBusinessId: null, role: null });
});

describe("Studio sticker collections — list/create route", () => {
  it("lists my collections, scoped to my personal workspace", async () => {
    const from = vi.fn(() => chain({ data: [collectionRow], error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await listGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.collections).toHaveLength(1);
    expect(body.collections[0].name).toBe("My stickers");
  });

  it("surfaces a clear 503 when the rollout hasn't been applied yet", async () => {
    const from = vi.fn(() => chain({ data: null, error: { message: 'relation "studio_sticker_collections" does not exist' } }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await listGet();
    expect(res.status).toBe(503);
  });

  it("creates a collection in my personal workspace", async () => {
    const from = vi.fn(() => chain({ data: collectionRow, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createPost(request("https://kebu.test/api/studio/sticker-collections", "POST", { name: "My stickers" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.collection.id).toBe(collectionId);
  });

  it("rejects a businessId that doesn't match the active workspace", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createPost(
      request("https://kebu.test/api/studio/sticker-collections", "POST", { name: "X", businessId: "33333333-3333-4333-8333-333333333333" }),
    );
    expect(res.status).toBe(409);
  });

  it("rejects malformed items (invalid closed-vocabulary value)", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await createPost(
      request("https://kebu.test/api/studio/sticker-collections", "POST", { name: "X", items: [{ id: "a", spec: { faceShape: "nonsense" } }] }),
    );
    expect(res.status).toBe(400);
  });
});

describe("Studio sticker collections — one route", () => {
  it("gets a single collection", async () => {
    const from = vi.fn(() => chain({ data: collectionRow, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await oneGet(request(`https://kebu.test/api/studio/sticker-collections/${collectionId}`, "GET"), ctx);
    expect(res.status).toBe(200);
  });

  it("404s on an id RLS hides or that doesn't exist", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await oneGet(request(`https://kebu.test/api/studio/sticker-collections/${collectionId}`, "GET"), ctx);
    expect(res.status).toBe(404);
  });

  it("rejects an invalid id before touching the database", async () => {
    const from = vi.fn();
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await oneGet(request(`https://kebu.test/api/studio/sticker-collections/bad`, "GET"), { params: Promise.resolve({ id: "bad" }) });
    expect(res.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it("updates a collection's name/items", async () => {
    const from = vi.fn(() => chain({ data: { ...collectionRow, name: "Renamed" }, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await onePatch(request(`https://kebu.test/api/studio/sticker-collections/${collectionId}`, "PATCH", { name: "Renamed" }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.collection.name).toBe("Renamed");
  });

  it("rejects an empty patch", async () => {
    const from = vi.fn();
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await onePatch(request(`https://kebu.test/api/studio/sticker-collections/${collectionId}`, "PATCH", {}), ctx);
    expect(res.status).toBe(400);
    expect(from).not.toHaveBeenCalled();
  });

  it("deletes a collection", async () => {
    const from = vi.fn(() => chain({ data: { id: collectionId }, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await oneDelete(request(`https://kebu.test/api/studio/sticker-collections/${collectionId}`, "DELETE"), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.deleted).toBe(true);
  });

  it("404s deleting something RLS hides or that doesn't exist", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await oneDelete(request(`https://kebu.test/api/studio/sticker-collections/${collectionId}`, "DELETE"), ctx);
    expect(res.status).toBe(404);
  });
});
