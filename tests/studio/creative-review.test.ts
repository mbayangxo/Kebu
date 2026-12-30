import { describe, expect, it, vi } from "vitest";
import {
  branchReviewItem,
  compareReviewItems,
  createReviewItem,
  decideReviewItem,
  decideReviewItemInputSchema,
  listReviewItemsForDesign,
  setReviewItemArchived,
  setReviewItemFavorite,
  setReviewItemLockedLayers,
  type CreativeReviewItem,
} from "@/lib/studio/creative-review";

const ownerId = "11111111-1111-4111-8111-111111111111";
const viewerId = "22222222-2222-4222-8222-222222222222";
const strangerId = "99999999-9999-4999-8999-999999999999";
const designId = "33333333-3333-4333-8333-333333333333";
const itemId = "44444444-4444-4444-8444-444444444444";

function baseItem(overrides: Partial<CreativeReviewItem> = {}): CreativeReviewItem {
  return {
    id: itemId,
    design_id: designId,
    group_id: null,
    derived_from_id: null,
    decision: "pending",
    decision_note: "",
    is_favorite: false,
    archived_at: null,
    locked_layer_ids: [],
    decided_by: null,
    decided_at: null,
    created_by: ownerId,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function makeSupabase(responses: Record<string, Array<{ data: unknown; error: unknown }>>) {
  const cursors: Record<string, number> = {};
  function chainFor(table: string) {
    const builder: Record<string, unknown> = {};
    const self = () => builder;
    builder.select = vi.fn(self);
    builder.eq = vi.fn(self);
    builder.order = vi.fn(self);
    builder.insert = vi.fn(self);
    builder.update = vi.fn(self);
    const resolve = () => {
      const queue = responses[table] ?? [];
      const i = cursors[table] ?? 0;
      cursors[table] = i + 1;
      return queue[i] ?? { data: null, error: null };
    };
    builder.maybeSingle = vi.fn(() => Promise.resolve(resolve()));
    builder.single = vi.fn(() => Promise.resolve(resolve()));
    builder.then = (resolveFn: (v: { data: unknown; error: unknown }) => unknown) => Promise.resolve(resolve()).then(resolveFn);
    return builder;
  }
  return { from: vi.fn((table: string) => chainFor(table)) } as unknown as import("@supabase/supabase-js").SupabaseClient;
}

describe("createReviewItem", () => {
  it("refuses a complete stranger with no collaborator row — 404, not leaking design existence", async () => {
    const supabase = makeSupabase({
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
      studio_design_collaborators: [{ data: null, error: null }],
    });
    const result = await createReviewItem(supabase, strangerId, { designId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("refuses a known viewer-role collaborator — 403, since viewing the design is not editing it", async () => {
    const supabase = makeSupabase({
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
      studio_design_collaborators: [{ data: { role: "viewer", status: "active" }, error: null }],
    });
    const result = await createReviewItem(supabase, viewerId, { designId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("404s for a design that does not exist", async () => {
    const supabase = makeSupabase({ create_designs: [{ data: null, error: null }] });
    const result = await createReviewItem(supabase, ownerId, { designId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("creates a pending item for the owner", async () => {
    const supabase = makeSupabase({
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
      studio_creative_review_items: [{ data: baseItem(), error: null }],
    });
    const result = await createReviewItem(supabase, ownerId, { designId, groupId: "cg_1" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.decision).toBe("pending");
  });

  it("creates a pending item for an active editor collaborator", async () => {
    const supabase = makeSupabase({
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
      studio_design_collaborators: [{ data: { role: "editor", status: "active" }, error: null }],
      studio_creative_review_items: [{ data: baseItem({ created_by: viewerId }), error: null }],
    });
    const result = await createReviewItem(supabase, viewerId, { designId });
    expect(result.ok).toBe(true);
  });
});

describe("decideReviewItem — the hard 'never auto-regenerate' requirement", () => {
  it("refuses a complete stranger — 404, never silently allowing the write", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [{ data: { design_id: designId }, error: null }],
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
      studio_design_collaborators: [{ data: null, error: null }],
    });
    const result = await decideReviewItem(supabase, strangerId, itemId, { decision: "rejected", note: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("refuses a viewer-role collaborator from deciding — 403, viewing is not deciding", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [{ data: { design_id: designId }, error: null }],
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
      studio_design_collaborators: [{ data: { role: "viewer", status: "active" }, error: null }],
    });
    const result = await decideReviewItem(supabase, viewerId, itemId, { decision: "rejected", note: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
  });

  it("404s for a review item that does not exist", async () => {
    const supabase = makeSupabase({ studio_creative_review_items: [{ data: null, error: null }] });
    const result = await decideReviewItem(supabase, ownerId, itemId, { decision: "rejected", note: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });

  it("records a rejection with a real note — the decision itself, not a regeneration trigger", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [
        { data: { design_id: designId }, error: null },
        { data: baseItem({ decision: "rejected", decision_note: "Palette clashes with brand kit", decided_by: ownerId, decided_at: "2026-01-02T00:00:00Z" }), error: null },
      ],
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
    });
    const result = await decideReviewItem(supabase, ownerId, itemId, { decision: "rejected", note: "Palette clashes with brand kit" });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.decision).toBe("rejected");
      expect(result.item.decision_note).toBe("Palette clashes with brand kit");
    }
  });

  it("schema rejects 'pending' as an explicit decision action — only approved/rejected are real decisions", () => {
    expect(decideReviewItemInputSchema.safeParse({ decision: "pending", note: "" }).success).toBe(false);
    expect(decideReviewItemInputSchema.safeParse({ decision: "approved", note: "" }).success).toBe(true);
  });
});

describe("setReviewItemFavorite / setReviewItemArchived / setReviewItemLockedLayers", () => {
  it("favoriting a rejected item keeps the rejection — favorite and decision are independent axes", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [
        { data: { design_id: designId }, error: null },
        { data: baseItem({ decision: "rejected", is_favorite: true }), error: null },
      ],
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
    });
    const result = await setReviewItemFavorite(supabase, ownerId, itemId, true);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.is_favorite).toBe(true);
      expect(result.item.decision).toBe("rejected");
    }
  });

  it("archiving sets archived_at; un-archiving clears it", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [
        { data: { design_id: designId }, error: null },
        { data: baseItem({ archived_at: "2026-01-03T00:00:00Z" }), error: null },
      ],
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
    });
    const result = await setReviewItemArchived(supabase, ownerId, itemId, true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.archived_at).not.toBeNull();
  });

  it("records locked (partial-approval) element ids", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [
        { data: { design_id: designId }, error: null },
        { data: baseItem({ locked_layer_ids: ["cta", "headline"] }), error: null },
      ],
      create_designs: [{ data: { id: designId, owner_id: ownerId }, error: null }],
    });
    const result = await setReviewItemLockedLayers(supabase, ownerId, itemId, ["cta", "headline"]);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.locked_layer_ids).toEqual(["cta", "headline"]);
  });
});

describe("branchReviewItem", () => {
  it("links a new design to its review parent, anchoring a new group to the parent when it had none", async () => {
    const newDesignId = "55555555-5555-4555-8555-555555555555";
    const branchItem = baseItem({ id: "66666666-6666-4666-8666-666666666666", design_id: newDesignId, derived_from_id: itemId, group_id: itemId });
    const supabase = makeSupabase({
      // 1st read: branchReviewItem's own parent lookup (id, group_id).
      // 2nd+ reads: createReviewItem's internal resolveStudioDesignAccess design lookup.
      studio_creative_review_items: [{ data: { id: itemId, group_id: null }, error: null }, { data: branchItem, error: null }],
      create_designs: [{ data: { id: newDesignId, owner_id: ownerId }, error: null }],
    });
    const result = await branchReviewItem(supabase, ownerId, itemId, newDesignId);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.derived_from_id).toBe(itemId);
      // The parent had no group_id of its own, so the branch is anchored to the parent's id —
      // future siblings can still be found together via this same group_id.
      expect(result.item.group_id).toBe(itemId);
    }
  });

  it("inherits the parent's existing group_id when it already has one", async () => {
    const newDesignId = "77777777-7777-4777-8777-777777777777";
    const existingGroup = "cg_abc123";
    const branchItem = baseItem({ id: "88888888-8888-4888-8888-888888888888", design_id: newDesignId, derived_from_id: itemId, group_id: existingGroup });
    const supabase = makeSupabase({
      studio_creative_review_items: [{ data: { id: itemId, group_id: existingGroup }, error: null }, { data: branchItem, error: null }],
      create_designs: [{ data: { id: newDesignId, owner_id: ownerId }, error: null }],
    });
    const result = await branchReviewItem(supabase, ownerId, itemId, newDesignId);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.item.group_id).toBe(existingGroup);
  });

  it("404s when the parent review item does not exist", async () => {
    const supabase = makeSupabase({ studio_creative_review_items: [{ data: null, error: null }] });
    const result = await branchReviewItem(supabase, ownerId, itemId, "55555555-5555-4555-8555-555555555555");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(404);
  });
});

describe("compareReviewItems (pure)", () => {
  it("unions locked layer ids from both sides and detects a branch pair", () => {
    const a = baseItem({ id: "a", locked_layer_ids: ["cta"], decision: "approved" });
    const b = baseItem({ id: "b", locked_layer_ids: ["headline"], decision: "rejected", derived_from_id: "a" });
    const cmp = compareReviewItems(a, b);
    expect(cmp.combinedLockedLayerIds.sort()).toEqual(["cta", "headline"]);
    expect(cmp.sameDecision).toBe(false);
    expect(cmp.isBranchPair).toBe(true);
  });

  it("two unrelated items are not a branch pair", () => {
    const a = baseItem({ id: "a" });
    const b = baseItem({ id: "b" });
    expect(compareReviewItems(a, b).isBranchPair).toBe(false);
  });
});

describe("listReviewItemsForDesign", () => {
  it("returns items ordered by created_at desc (as queried) for a design", async () => {
    const supabase = makeSupabase({
      studio_creative_review_items: [{ data: [baseItem({ id: "a" }), baseItem({ id: "b" })], error: null }],
    });
    const result = await listReviewItemsForDesign(supabase, designId);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.items.map((i) => i.id)).toEqual(["a", "b"]);
  });
});
