import { beforeEach, describe, expect, it, vi } from "vitest";
const checkoutAuthority = vi.hoisted(() => vi.fn());
vi.mock("@/lib/opportunity/admin", () => ({ createServiceClient: checkoutAuthority }));
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/auth", () => ({ requireUser: auth }));
const jokoCheckout = vi.hoisted(() => vi.fn());
vi.mock("@/lib/joko/payments", () => ({ createJokoCheckout: jokoCheckout }));
const payoutSettings = vi.hoisted(() => vi.fn());
vi.mock("@/lib/create/developer-payouts", () => ({ getDeveloperPayoutSettings: payoutSettings }));
import { GET as browseGet } from "@/app/api/studio/creative-assets/route";
import { GET as devGet, POST as devPost } from "@/app/api/studio/creative-assets/developer/route";
import { PATCH as statusPatch } from "@/app/api/studio/creative-assets/[id]/route";
import { POST as acquirePost } from "@/app/api/studio/creative-assets/[id]/acquire/route";
import { GET as reviewQueueGet } from "@/app/api/studio/creative-assets/review/route";
import { POST as reviewPost } from "@/app/api/studio/creative-assets/review/[id]/route";

const userId = "11111111-1111-4111-8111-111111111111";
const devProfileId = "22222222-2222-4222-8222-222222222222";
const assetId = "33333333-3333-4333-8333-333333333333";

const devProfileRow = { id: devProfileId, user_id: userId, display_name: "Dev", bio: null, website_url: null, status: "approved", created_at: "2026-10-20T00:00:00Z" };
const assetRow = {
  id: assetId, developer_id: devProfileId, slug: "kente-stripe", kind: "pattern", name: "Kente stripe",
  description: null, category: "pattern", tags: [], file_url: "https://files.example/kente.png",
  preview_url: null, license_note: "Free to use in your Kebu designs.", price_cents: 0, acquire_count: 0,
  status: "published", created_at: "2026-10-20T00:00:00Z", updated_at: "2026-10-20T00:00:00Z",
};

function chain(result: { data: unknown; error: unknown }) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.ilike = vi.fn(self);
  builder.order = vi.fn(self);
  builder.limit = vi.fn().mockResolvedValue(result);
  builder.maybeSingle = vi.fn().mockResolvedValue(result);
  builder.single = vi.fn().mockResolvedValue(result);
  builder.insert = vi.fn(self);
  builder.update = vi.fn(self);
  builder.then = undefined;
  return builder;
}

function request(url: string, method: string, body?: unknown) {
  return new Request(url, { method, headers: { "Content-Type": "application/json" }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
}
const ctx = { params: Promise.resolve({ id: assetId }) };

beforeEach(() => { vi.clearAllMocks(); checkoutAuthority.mockReturnValue(null); });

describe("Studio creative assets — browse route", () => {
  it("lists published assets", async () => {
    const from = vi.fn(() => chain({ data: [assetRow], error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await browseGet(request("https://kebu.test/api/studio/creative-assets", "GET"));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].name).toBe("Kente stripe");
    expect(body.items[0]).not.toHaveProperty("fileUrl");
  });
});

describe("Studio creative assets — developer route", () => {
  it("returns an empty profile and no items for a brand new user", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return chain({ data: null, error: null });
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.profile).toBeNull();
    expect(body.items).toEqual([]);
  });

  it("publishes a new free asset, auto-creating an approved developer profile", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") {
        return { ...chain({ data: null, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      }
      if (table === "marketplace_creative_assets") {
        return { ...chain({ data: null, error: null }), insert: vi.fn(() => chain({ data: assetRow, error: null })) };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", {
        kind: "pattern",
        name: "Kente stripe",
        fileUrl: "https://files.example/kente.png",
        publish: true,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.item.status).toBe("published");
  });

  it("rejects a listing with no kind", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", { name: "Missing kind", fileUrl: "https://files.example/a.png" }),
    );
    expect(res.status).toBe(400);
  });

  it("rejects a non-url file", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", { kind: "photo", name: "Bad file", fileUrl: "not-a-url" }),
    );
    expect(res.status).toBe(400);
  });

  it("real bug fix regression: a priced listing's price actually reaches the database insert, not silently dropped to free", async () => {
    payoutSettings.mockResolvedValue({ ok: true, settings: { complete: true } });
    let insertedPriceCents: number | undefined;
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return { ...chain({ data: devProfileRow, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      if (table === "marketplace_creative_assets") {
        return {
          ...chain({ data: null, error: null }),
          insert: vi.fn((row: { price_cents: number }) => {
            insertedPriceCents = row.price_cents;
            return chain({ data: { ...assetRow, price_cents: row.price_cents }, error: null });
          }),
        };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", {
        kind: "pattern",
        name: "Priced pattern",
        fileUrl: "https://files.example/kente.png",
        priceCents: 2500,
        publish: true,
      }),
    );
    expect(res.status).toBe(200);
    expect(insertedPriceCents).toBe(2500); // before the fix, priceCents never reached createSchema's parsed output at all — this was always 0
  });

  it("publishes a motion_preset listing via payload, not fileUrl", async () => {
    const preset = { version: 1, name: "Pop in", sourceType: "image", motion: { preset: "fade_up" } };
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return { ...chain({ data: devProfileRow, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      if (table === "marketplace_creative_assets") {
        return { ...chain({ data: null, error: null }), insert: vi.fn(() => chain({ data: { ...assetRow, kind: "motion_preset", file_url: null, payload: preset }, error: null })) };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", { kind: "motion_preset", name: "Pop in", payload: preset, publish: true }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
  });
});

describe("Studio creative assets — status route", () => {
  it("rejects an invalid status value", async () => {
    const from = vi.fn(() => chain({ data: null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await statusPatch(
      request(`https://kebu.test/api/studio/creative-assets/${assetId}`, "PATCH", { status: "deleted" }),
      ctx,
    );
    expect(res.status).toBe(400);
  });

  it("404s when the asset is not mine", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return chain({ data: devProfileRow, error: null });
      if (table === "marketplace_creative_assets") return chain({ data: [], error: null });
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await statusPatch(
      request(`https://kebu.test/api/studio/creative-assets/${assetId}`, "PATCH", { status: "archived" }),
      ctx,
    );
    expect(res.status).toBe(404);
  });
});

describe("Studio creative assets — acquire route", () => {
  it.each(["invalid-json", "invalid-method", "invalid-id"])("rejects %s before acquiring trusted write authority", async scenario => {
    const from = vi.fn(); auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const req = scenario === "invalid-json" ? new Request("https://kebu.test/api/studio/creative-assets/acquire", { method: "POST", body: "{" }) : request("https://kebu.test/api/studio/creative-assets/acquire", "POST", { method: scenario === "invalid-method" ? "bogus" : "joko" });
    const res = await acquirePost(req, scenario === "invalid-id" ? { params: Promise.resolve({ id: "invalid" }) } : ctx);
    expect(res.status).toBe(400); expect(from).not.toHaveBeenCalled(); expect(checkoutAuthority).not.toHaveBeenCalled(); expect(jokoCheckout).not.toHaveBeenCalled();
  });
  it("fails closed for paid checkout when trusted write authority is unavailable", async () => {
    const from = vi.fn(table => chain({ data: table === "marketplace_creative_assets" ? { ...assetRow, price_cents: 2000 } : null, error: null }));
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await acquirePost(request(`https://kebu.test/api/studio/creative-assets/${assetId}/acquire`, "POST"), ctx);
    expect(res.status).toBe(503);
    expect(jokoCheckout).not.toHaveBeenCalled();
    expect((await res.json()).error).toContain("Secure checkout");
  });

  it("adds a free published asset to the caller's library", async () => {
    const from = vi.fn((table: string) => {
      if (table === "marketplace_creative_assets") return chain({ data: { ...assetRow, acquire_count: 0 }, error: null });
      if (table === "creative_asset_library") {
        return { ...chain({ data: null, error: null }), insert: vi.fn().mockResolvedValue({ data: null, error: null }) };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await acquirePost(request(`https://kebu.test/api/studio/creative-assets/${assetId}/acquire`, "POST"), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.alreadyOwned).toBe(false);
  });

  it("404s on an asset that does not exist or is not published", async () => {
    const from = vi.fn((table: string) => {
      if (table === "marketplace_creative_assets") return chain({ data: null, error: null });
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await acquirePost(request(`https://kebu.test/api/studio/creative-assets/${assetId}/acquire`, "POST"), ctx);
    expect(res.status).toBe(404);
  });

  it("starts a real Joko checkout for a priced asset instead of unlocking it directly", async () => {
    const pendingRow = { id: "44444444-4444-4444-8444-444444444444" };
    const update = vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ data: null, error: null }) });
    const from = vi.fn((table: string) => {
      if (table === "marketplace_creative_assets") return chain({ data: { ...assetRow, price_cents: 2000 }, error: null });
      if (table === "creative_asset_library") {
        return {
          ...chain({ data: null, error: null }),
          insert: vi.fn(() => ({ select: vi.fn(() => ({ single: vi.fn().mockResolvedValue({ data: pendingRow, error: null }) })) })),
          update,
        };
      }
      throw new Error("unexpected table " + table);
    });
    const adminFrom = vi.fn(from);
    checkoutAuthority.mockReturnValue({ from: adminFrom });
    auth.mockResolvedValue({ user: { id: userId, email: "buyer@example.test" }, supabase: { from } });
    jokoCheckout.mockResolvedValue({ ok: true, paymentUrl: "https://joko.test/checkout/abc", paymentId: "pay_abc" });

    const res = await acquirePost(request(`https://kebu.test/api/studio/creative-assets/${assetId}/acquire`, "POST"), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.paymentUrl).toBe("https://joko.test/checkout/abc");
    expect(body.alreadyOwned).toBe(false);
    expect(adminFrom).toHaveBeenCalledWith("creative_asset_library");
    expect(jokoCheckout).toHaveBeenCalledWith(expect.objectContaining({ amountXof: 2000, customerEmail: "buyer@example.test" }));
  });
});

describe("Studio creative assets — reviewed kinds (model/environment/template)", () => {
  it("routes a published model submission into pending_review instead of publishing instantly", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") {
        return { ...chain({ data: devProfileRow, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      }
      if (table === "marketplace_creative_assets") {
        return {
          ...chain({ data: null, error: null }),
          insert: vi.fn((row: { status: string }) => chain({ data: { ...assetRow, kind: "model", status: row.status }, error: null })),
        };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", {
        kind: "model", name: "Market stall 3D model", fileUrl: "https://files.example/stall.glb", publish: true,
      }),
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.item.status).toBe("pending_review");
    expect(body.message).toMatch(/reviewer/i);
  });

  it("still publishes a model draft (publish:false) as 'draft', not pending_review", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return { ...chain({ data: devProfileRow, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      if (table === "marketplace_creative_assets") {
        return { ...chain({ data: null, error: null }), insert: vi.fn((row: { status: string }) => chain({ data: { ...assetRow, kind: "model", status: row.status }, error: null })) };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", { kind: "model", name: "WIP model", fileUrl: "https://files.example/stall.glb" }),
    );
    const body = await res.json();
    expect(body.item.status).toBe("draft");
  });

  it("warns, but still accepts, a model submission whose file doesn't look like a GLB", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return { ...chain({ data: devProfileRow, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      if (table === "marketplace_creative_assets") {
        return { ...chain({ data: null, error: null }), insert: vi.fn((row: { status: string }) => chain({ data: { ...assetRow, kind: "model", status: row.status }, error: null })) };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", { kind: "model", name: "Suspicious model", fileUrl: "https://files.example/stall.zip", publish: true }),
    );
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.warning).toMatch(/\.glb/);
  });

  it("does not route an unreviewed kind (sticker) into pending_review", async () => {
    const from = vi.fn((table: string) => {
      if (table === "developer_profiles") return { ...chain({ data: devProfileRow, error: null }), insert: vi.fn(() => chain({ data: devProfileRow, error: null })) };
      if (table === "marketplace_creative_assets") {
        return { ...chain({ data: null, error: null }), insert: vi.fn((row: { status: string }) => chain({ data: { ...assetRow, kind: "sticker", status: row.status }, error: null })) };
      }
      throw new Error("unexpected table " + table);
    });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { from } });
    const res = await devPost(
      request("https://kebu.test/api/studio/creative-assets/developer", "POST", { kind: "sticker", name: "Fire sticker", fileUrl: "https://files.example/fire.png", publish: true }),
    );
    const body = await res.json();
    expect(body.item.status).toBe("published");
    expect(body.message).toBeUndefined();
  });
});

describe("Studio creative assets — quality-review queue route", () => {
  it("lists the pending-review queue", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [{ ...assetRow, id: "pending-1", kind: "model", status: "pending_review" }], error: null });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewQueueGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(rpc).toHaveBeenCalledWith("list_pending_creative_asset_reviews");
    expect(body.items).toHaveLength(1);
    expect(body.items[0].kind).toBe("model");
  });

  it("returns an empty queue (never leaks rows) for a non-reviewer — filtering happens in the database function", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: [], error: null });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewQueueGet();
    const body = await res.json();
    expect(body.items).toEqual([]);
  });

  it("surfaces a clear 503 when the rollout hasn't been applied yet", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'function public.list_pending_creative_asset_reviews() does not exist' } });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewQueueGet();
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/rollout/i);
  });
});

describe("Studio creative assets — review decision route", () => {
  it("approves a pending submission", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: assetId, status: "published" }, error: null });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewPost(request(`https://kebu.test/api/studio/creative-assets/review/${assetId}`, "POST", { action: "approve" }), ctx);
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("review_creative_asset", { p_id: assetId, p_action: "approve", p_reason: null });
    const body = await res.json();
    expect(body.item.status).toBe("published");
  });

  it("rejects without a reason at the route layer, before ever calling the database", async () => {
    const rpc = vi.fn();
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewPost(request(`https://kebu.test/api/studio/creative-assets/review/${assetId}`, "POST", { action: "reject" }), ctx);
    expect(res.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("rejects with a reason", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: { id: assetId, status: "rejected" }, error: null });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewPost(
      request(`https://kebu.test/api/studio/creative-assets/review/${assetId}`, "POST", { action: "reject", reason: "Low-poly mesh is broken" }),
      ctx,
    );
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith("review_creative_asset", { p_id: assetId, p_action: "reject", p_reason: "Low-poly mesh is broken" });
  });

  it("surfaces 403 when the database says the caller isn't a reviewer — the route trusts the database's authorization, not its own guess", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "42501", message: "Not authorized to review creative assets" } });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewPost(request(`https://kebu.test/api/studio/creative-assets/review/${assetId}`, "POST", { action: "approve" }), ctx);
    expect(res.status).toBe(403);
  });

  it("surfaces 409 when the submission isn't awaiting review any more", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { code: "40001", message: "Only a submission awaiting review can be reviewed" } });
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewPost(request(`https://kebu.test/api/studio/creative-assets/review/${assetId}`, "POST", { action: "approve" }), ctx);
    expect(res.status).toBe(409);
  });

  it("rejects an invalid asset id before touching the database", async () => {
    const rpc = vi.fn();
    auth.mockResolvedValue({ user: { id: userId }, supabase: { rpc } });
    const res = await reviewPost(
      request(`https://kebu.test/api/studio/creative-assets/review/not-a-uuid`, "POST", { action: "approve" }),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(res.status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });
});
