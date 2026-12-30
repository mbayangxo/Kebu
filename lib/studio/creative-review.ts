import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { resolveStudioDesignAccess } from "@/lib/studio/design-access";

/**
 * Creative Review Room (roadmap §12's "Professional Creative Review", = roadmap phase 3K) —
 * first real slice. One shared review workspace across every Studio product that stores its
 * output as a public.create_designs row (confirmed by audit — see
 * supabase/migrations/20261229010001_studio_creative_review.sql's own doc comment), not a per-product system.
 *
 * HARD REQUIREMENT, enforced structurally, not just by convention: "rejection is never
 * auto-interpreted as regenerate." Nothing in this module imports or calls any AI generation
 * function (lib/yande/*, lib/studio/ad-concepts-generate.ts, lib/generation/engine.ts, etc.) —
 * decideReviewItem() below only ever writes decision/decision_note/decided_by/decided_at.
 * tests/studio/creative-review-no-auto-regenerate.test.ts is a static source scan that fails
 * this file's own commit if that ever stops being true, the same way
 * tests/security/error-sanitization.test.ts polices a different hard requirement.
 *
 * Deferred, explicitly NOT built in this slice (see the handback report, not hidden here):
 * Creative Taste Lab learning from decision_note, Character Style Intelligence, Look
 * Development Lab, Set/World Development, side-by-side comparison UI beyond the pure
 * compareReviewItems() data helper below, and extending past create_designs to non-canvas
 * Studio surfaces (e.g. a Video Studio render that is not itself a create_designs row).
 */

export const REVIEW_DECISIONS = ["pending", "approved", "rejected"] as const;
export type ReviewDecision = (typeof REVIEW_DECISIONS)[number];

export type CreativeReviewItem = {
  id: string;
  design_id: string;
  group_id: string | null;
  derived_from_id: string | null;
  decision: ReviewDecision;
  decision_note: string;
  is_favorite: boolean;
  archived_at: string | null;
  locked_layer_ids: string[];
  decided_by: string | null;
  decided_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export const REVIEW_ITEM_SELECT =
  "id, design_id, group_id, derived_from_id, decision, decision_note, is_favorite, archived_at, locked_layer_ids, decided_by, decided_at, created_by, created_at, updated_at";

export const createReviewItemInputSchema = z.object({
  designId: z.string().trim().uuid(),
  groupId: z.string().trim().max(120).nullable().optional(),
  derivedFromId: z.string().trim().uuid().nullable().optional(),
});
export type CreateReviewItemInput = z.infer<typeof createReviewItemInputSchema>;

export const decideReviewItemInputSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(1000).default(""),
});
export type DecideReviewItemInput = z.infer<typeof decideReviewItemInputSchema>;

/** CanvasLayer ids (lib/studio/canvas-document.ts's own id shape: 1–40 chars). */
export const lockedLayerIdsInputSchema = z.object({
  layerIds: z.array(z.string().trim().min(1).max(40)).max(64),
});

type Result<T> = { ok: true; item: T } | { ok: false; error: string; status: number };
type ListResult = { ok: true; items: CreativeReviewItem[] } | { ok: false; error: string; status: number };

/** A real pending item is created whenever a design is generated for review — e.g. one per
 * sibling in an Advertising & Campaign Studio batch. Requires editor access to the design. */
export async function createReviewItem(
  supabase: SupabaseClient,
  userId: string,
  input: CreateReviewItemInput,
): Promise<Result<CreativeReviewItem>> {
  const access = await resolveStudioDesignAccess(supabase, { designId: input.designId, userId });
  if (!access) return { ok: false, error: "Design not found.", status: 404 };
  if (!access.canEdit) return { ok: false, error: "You do not have edit access to this design.", status: 403 };

  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .insert({
      design_id: input.designId,
      group_id: input.groupId ?? null,
      derived_from_id: input.derivedFromId ?? null,
      created_by: userId,
    })
    .select(REVIEW_ITEM_SELECT)
    .single();
  if (error || !data) return { ok: false, error: "Could not create the review item.", status: 500 };
  return { ok: true, item: data as CreativeReviewItem };
}

export async function listReviewItemsForDesign(supabase: SupabaseClient, designId: string): Promise<ListResult> {
  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .select(REVIEW_ITEM_SELECT)
    .eq("design_id", designId)
    .order("created_at", { ascending: false });
  if (error) return { ok: false, error: "Could not load review items.", status: 500 };
  return { ok: true, items: (data ?? []) as CreativeReviewItem[] };
}

/** Every sibling/branch sharing one group_id — the batch or branch family, in creation order,
 * for side-by-side comparison. */
export async function listReviewItemsForGroup(supabase: SupabaseClient, groupId: string): Promise<ListResult> {
  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .select(REVIEW_ITEM_SELECT)
    .eq("group_id", groupId)
    .order("created_at", { ascending: true });
  if (error) return { ok: false, error: "Could not load this group's review items.", status: 500 };
  return { ok: true, items: (data ?? []) as CreativeReviewItem[] };
}

async function loadItemDesignId(supabase: SupabaseClient, itemId: string): Promise<string | null> {
  const { data } = await supabase.from("studio_creative_review_items").select("design_id").eq("id", itemId).maybeSingle();
  return (data?.design_id as string | undefined) ?? null;
}

async function requireEditorForItem(
  supabase: SupabaseClient,
  userId: string,
  itemId: string,
): Promise<{ ok: true } | { ok: false; error: string; status: number }> {
  const designId = await loadItemDesignId(supabase, itemId);
  if (!designId) return { ok: false, error: "Review item not found.", status: 404 };
  const access = await resolveStudioDesignAccess(supabase, { designId, userId });
  if (!access) return { ok: false, error: "Review item not found.", status: 404 };
  if (!access.canEdit) return { ok: false, error: "You do not have edit access to this design.", status: 403 };
  return { ok: true };
}

/**
 * Records an approve/reject decision — and ONLY that decision. This function does not call,
 * import, or trigger any generation/regeneration path. A rejection is a signal a human (and
 * later, an authorized Creative Taste Lab) can learn from via decision_note; it is never by
 * itself a "try again" instruction. See this module's own top-of-file doc comment.
 */
export async function decideReviewItem(
  supabase: SupabaseClient,
  userId: string,
  itemId: string,
  input: DecideReviewItemInput,
): Promise<Result<CreativeReviewItem>> {
  const gate = await requireEditorForItem(supabase, userId, itemId);
  if (!gate.ok) return gate;

  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .update({
      decision: input.decision,
      decision_note: input.note,
      decided_by: userId,
      decided_at: new Date().toISOString(),
    })
    .eq("id", itemId)
    .select(REVIEW_ITEM_SELECT)
    .single();
  if (error || !data) return { ok: false, error: "Could not save this decision.", status: 500 };
  return { ok: true, item: data as CreativeReviewItem };
}

/** Rejecting and favoriting are independent axes — "reject-and-learn" still lets a reviewer
 * keep a rejected concept favorited for later reference, so this never clears is_favorite. */
export async function setReviewItemFavorite(
  supabase: SupabaseClient,
  userId: string,
  itemId: string,
  isFavorite: boolean,
): Promise<Result<CreativeReviewItem>> {
  const gate = await requireEditorForItem(supabase, userId, itemId);
  if (!gate.ok) return gate;
  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .update({ is_favorite: isFavorite })
    .eq("id", itemId)
    .select(REVIEW_ITEM_SELECT)
    .single();
  if (error || !data) return { ok: false, error: "Could not update favorite.", status: 500 };
  return { ok: true, item: data as CreativeReviewItem };
}

/** Archiving removes an item from the active queue without destroying its decision history —
 * the honest alternative to deleting a reviewed item. */
export async function setReviewItemArchived(
  supabase: SupabaseClient,
  userId: string,
  itemId: string,
  archived: boolean,
): Promise<Result<CreativeReviewItem>> {
  const gate = await requireEditorForItem(supabase, userId, itemId);
  if (!gate.ok) return gate;
  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq("id", itemId)
    .select(REVIEW_ITEM_SELECT)
    .single();
  if (error || !data) return { ok: false, error: "Could not update archive state.", status: 500 };
  return { ok: true, item: data as CreativeReviewItem };
}

/** Partial approval / element-level locking: records which CanvasLayer ids a reviewer wants
 * preserved if this concept is revised. Replaces the full set each call (the caller sends the
 * complete locked set, not a delta) — simplest honest contract for a first slice. */
export async function setReviewItemLockedLayers(
  supabase: SupabaseClient,
  userId: string,
  itemId: string,
  layerIds: string[],
): Promise<Result<CreativeReviewItem>> {
  const gate = await requireEditorForItem(supabase, userId, itemId);
  if (!gate.ok) return gate;
  const { data, error } = await supabase
    .from("studio_creative_review_items")
    .update({ locked_layer_ids: layerIds })
    .eq("id", itemId)
    .select(REVIEW_ITEM_SELECT)
    .single();
  if (error || !data) return { ok: false, error: "Could not update locked elements.", status: 500 };
  return { ok: true, item: data as CreativeReviewItem };
}

/**
 * Creative branching: records that `newDesignId` is a revision/branch grown out of
 * `parentItemId`, in the same group (or, for a first branch off an ungrouped item, a new group
 * anchored to the parent so future siblings can still be found together). Only links records —
 * it does not generate the new design's canvas itself; that happens wherever the caller
 * produces newDesignId (e.g. a future revision-aware ad-concept generator that reads the
 * parent's locked_layer_ids to preserve approved elements).
 */
export async function branchReviewItem(
  supabase: SupabaseClient,
  userId: string,
  parentItemId: string,
  newDesignId: string,
): Promise<Result<CreativeReviewItem>> {
  const { data: parent } = await supabase
    .from("studio_creative_review_items")
    .select("id, group_id")
    .eq("id", parentItemId)
    .maybeSingle();
  if (!parent) return { ok: false, error: "Parent review item not found.", status: 404 };

  return createReviewItem(supabase, userId, {
    designId: newDesignId,
    groupId: (parent.group_id as string | null) ?? (parent.id as string),
    derivedFromId: parentItemId,
  });
}

export type ReviewItemComparison = {
  a: CreativeReviewItem;
  b: CreativeReviewItem;
  /** Layer ids locked on either side — a revision generator reading both should preserve the
   * union, not just one side's choices. */
  combinedLockedLayerIds: string[];
  sameDecision: boolean;
  isBranchPair: boolean;
};

/** Pure side-by-side comparison data for two review items — no I/O, consumed directly by a
 * comparison UI. */
export function compareReviewItems(a: CreativeReviewItem, b: CreativeReviewItem): ReviewItemComparison {
  const combinedLockedLayerIds = [...new Set([...a.locked_layer_ids, ...b.locked_layer_ids])];
  return {
    a,
    b,
    combinedLockedLayerIds,
    sameDecision: a.decision === b.decision,
    isBranchPair: a.derived_from_id === b.id || b.derived_from_id === a.id,
  };
}
