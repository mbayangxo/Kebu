import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { boardDraftSchema, type BoardItem, type CreativeDirectorBoard } from "@/lib/studio/creative-director";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";

/**
 * Yandé's first CREATION-shaped capability on the shared creative-tool interface
 * (lib/yande/creative-tools.ts, ledger D32 / queue #15) — closing the gap D45 itself named
 * still open after Creative Director's boards feature was reconciled onto this branch: "no
 * AI-driven board creation yet, only human CRUD + a read-only analyze call"
 * (app/api/studio/creative-director/analyze/route.ts already extracts a real
 * `originalConceptDirection` from a board's references, but nothing writes it anywhere — a
 * human has to manually create a concept/note item from it).
 *
 * Every other capability on this interface so far PATCHES one existing bounded value
 * (parallax/canvas/interaction-action/3D's mood-material/timeline). This one APPENDS a new
 * item to a real list instead — the interface supports that shape fine: TState is the real
 * current board (including its existing items, for grounding and non-duplication), the "patch"
 * is the new item's bounded fields, and `applyPatch` is `appendBoardItem` plus the same
 * full-object revalidation every other capability already does.
 *
 * Real resource-scoped state, same as 3D: a board is one specific, real, workspace-scoped row
 * (`studio_creative_director_boards`), read and written back server-side — this is the second
 * capability that genuinely needs `authorize`, after 3D. `authorizeCreativeDirectorBoardEdit`
 * delegates to the EXACT same scoped-query pattern `app/api/studio/creative-director/boards/
 * route.ts`'s own GET/PATCH handlers already use (`loadActiveWorkspaceScope` + a business-id-
 * or-owner-id-scoped select) — not a new, parallel permission mechanism, same real RLS-backed
 * access boundary the rest of Creative Director already relies on.
 *
 * Bounded to ONE item kind this first slice, chosen deliberately: `concept` (title +
 * description) — this is literally what `analyze` already extracts as
 * `originalConceptDirection`, the most direct, lowest-risk bridge from "Yandé can already
 * analyze this board" to "Yandé can now act on that analysis." Every other real item kind was
 * read and deliberately excluded this round:
 * - `annotation` (requires a real `targetItemId` reference into the board's own items — the
 *   same hallucinated-reference risk class 3D's object re-skinning and interaction-action's
 *   target already guard against). Built as a second slice below
 *   (`creativeDirectorAnnotationPatchSchema` / `applyCreativeDirectorAnnotationPatch`) — see
 *   that section's own doc comment for the real identity scheme used, since board items have no
 *   id of their own the way a builder element or a 3D object does.
 * - `storyboard` (ordering + an image URL — structural and asset-risk, not pure text).
 * - `shot`/`palette`/`note` — plausible, bounded, likely-safe future slices; simply not yet
 *   scoped, the same honest "not evaluated as unsafe, just not yet done" reasoning 3D's own
 *   `stops` field got.
 * - `taarReferenceSchema`'s `reference`/`asset` kinds — these carry licensing/attribution
 *   claims (`license`, `attribution`) and external `mediaUrl`s Yandé has no way to verify
 *   independently. Explicitly, permanently out of scope for AI creation — licensing must stay
 *   human-verified, the same discipline this session's D36 segmentation-model licensing work
 *   already applied.
 */
// `title` is optional, not required, so the model has the same honest "I genuinely cannot
// propose a confident concept" escape hatch every other capability's patch schema gives it (an
// empty `{}` patch) — a required field here would force a guess every time instead.
export const creativeDirectorConceptPatchSchema = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  description: z.string().trim().max(2000).default(""),
});
export type CreativeDirectorConceptPatch = z.infer<typeof creativeDirectorConceptPatchSchema>;

function summarizeItem(item: BoardItem): string {
  switch (item.kind) {
    case "concept":
      return `concept "${item.title}"`;
    case "note":
      return `note: ${item.text.slice(0, 80)}`;
    case "annotation":
      return `annotation on ${item.targetItemId}: ${item.text.slice(0, 60)}`;
    case "storyboard":
      return `storyboard frame ${item.order}: ${item.description.slice(0, 60)}`;
    case "shot":
      return `shot (${item.shotType || "unspecified"}): ${item.description.slice(0, 60)}`;
    case "palette":
      return `palette: ${item.colors.join(", ")}`;
    case "reference":
    case "asset":
      return `${item.kind} (${item.mediaType}, ${item.source})`;
  }
}

export function buildCreativeDirectorConceptSystemPrompt(board: CreativeDirectorBoard, instruction: string): string {
  return [
    "You translate one plain-language instruction into a single new, bounded CONCEPT item (title + description) for a Kebu Creative Director board.",
    "Propose only a genuinely original creative direction informed by the board's existing items — never a close copy of any one reference or existing concept already on it.",
    "You may set only: title (1-160 characters) and description (up to 2000 characters, may be empty if the title alone says it all).",
    "If you genuinely cannot propose a confident, original concept from what's on this board and the instruction, return an empty object (no title) rather than guessing.",
    "",
    `Board title: "${board.title}"`,
    `This board's ${board.items.length} existing item(s): ${JSON.stringify(board.items.map(summarizeItem))}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Appends the proposed concept to the board's real item list and re-validates the WHOLE board
 * (title + every item, old and new) against the real native `boardDraftSchema` — reject, never
 * clamp, an invalid result. Mirrors every other capability's applyXEditPatch shape; the only
 * difference is this merge APPENDS rather than patches an existing value in place. */
export function applyCreativeDirectorConceptPatch(
  board: CreativeDirectorBoard,
  // Pre-default INPUT shape (z.input, not z.infer's post-default z.output): description is
  // genuinely optional here. The function is defensive about a missing description (see below),
  // so its own type must allow omitting it — a direct caller that skips schema.parse() (a test,
  // or any future caller) is not misusing the function by leaving description out.
  patch: z.input<typeof creativeDirectorConceptPatchSchema>,
): { ok: true; board: CreativeDirectorBoard } | { ok: false; error: string } {
  if (!patch.title?.trim()) return { ok: false, error: "Yandé could not propose a confident concept for this board." };
  // `?? ""`, not relying solely on the zod schema's own .default(""): that default only
  // applies when input actually passes through schema.parse() (as yandeStructured's own output
  // does in real use) — defensive here too, so a direct call with description omitted entirely
  // (e.g. a future caller, or a test) behaves identically rather than writing `undefined`.
  const newItem: BoardItem = { kind: "concept", title: patch.title, description: patch.description ?? "" };
  const nextItems = [...board.items, newItem];
  const parsed = boardDraftSchema.safeParse({ title: board.title, items: nextItems });
  if (!parsed.success) return { ok: false, error: "That concept would make this board invalid." };
  return { ok: true, board: { ...board, title: parsed.data.title, items: parsed.data.items } };
}

/**
 * Second slice, same board, a different item kind: `annotation` — a short comment that points
 * at one of the board's own EXISTING items (`targetItemId` + `text`). This is exactly the item
 * kind §16's own doc comment flagged as needing "the same hallucinated-reference risk class 3D's
 * object re-skinning and interaction-action's target already guard against" before it could be
 * exposed to Yandé at all — this slice is that guard, built the same way both of those were.
 *
 * The real native `annotationItemSchema` (lib/studio/creative-director.ts) bounds `targetItemId`
 * to a 1-100 character string but — unlike 3D's `spaceObjectSchema` or a builder element, which
 * each carry their own real, assigned `id` — NO board item anywhere in the real schema has an
 * id of its own. There is, today, no existing "real identity" to check a proposed `targetItemId`
 * against. Rather than invent one, this uses the one real, already-stable identity the native
 * product itself relies on: a board's own `items` array is append-only in the real shipped API
 * (`PATCH /boards` — lib/studio/creative-director.ts's `appendBoardItem`, and this module's own
 * concept-append above — both only ever append; no route deletes or reorders a board's items).
 * So an item's current index IS a real, stable address today — not a convenience assumption.
 * `targetItemId` is that index, as a string (e.g. "0", "1", …), exactly the shape the native
 * schema's own bounds (a short string) already allow.
 *
 * Honest limitation, not glossed over: if a future delete/reorder capability is ever added to
 * Creative Director's boards, index-based targeting breaks silently for any OLDER annotation
 * already pointing at a shifted index — that capability would need to either reassign targets on
 * delete/reorder or move to a real assigned item id first. Not a concern today because no such
 * route exists; flagged here so it isn't rediscovered the hard way later.
 */
// `targetItemId` is required — unlike concept's optional `title`, there is no sensible "empty"
// annotation: an annotation that doesn't point at anything or say anything isn't a partial
// proposal, it's not an annotation. The honest "I can't do this" escape hatch is the function
// returning ok:false below, not an empty/partial patch.
export const creativeDirectorAnnotationPatchSchema = z.object({
  targetItemId: z.string().trim().min(1).max(100).optional(),
  text: z.string().trim().max(2000).optional(),
});
export type CreativeDirectorAnnotationPatch = z.infer<typeof creativeDirectorAnnotationPatchSchema>;

export function buildCreativeDirectorAnnotationSystemPrompt(board: CreativeDirectorBoard, instruction: string): string {
  return [
    "You translate one plain-language instruction into a single new ANNOTATION item (a short comment pointing at one EXISTING item already on this Kebu Creative Director board) for Yandé to add.",
    "You may set only: targetItemId (REQUIRED — the exact index string of one of the real existing items listed below; never invent one, never target an item that isn't listed) and text (your comment, 1-2000 characters).",
    "If you genuinely cannot find a confident, relevant existing item to annotate, or cannot write a genuinely useful comment, return an empty object (omit targetItemId) rather than guessing or inventing an item.",
    "",
    `Board title: "${board.title}"`,
    `This board's ${board.items.length} existing item(s), by their real index — target one of these exact index strings: ${JSON.stringify(board.items.map((item, index) => ({ targetItemId: String(index), summary: summarizeItem(item) })))}`,
    "",
    `Instruction: "${instruction}"`,
  ].join("\n");
}

/** Appends the proposed annotation to the board's real item list, after the one check the native
 * schema's own bounds cannot do on its own — that the chosen `targetItemId` actually names an
 * EXISTING item, the same hallucinated-reference rejection interaction-action-edit already does
 * for a hallucinated `targetNodeId` and 3D's immersive-space-edit already does for a hallucinated
 * object id — then re-validates the WHOLE board, reject-never-clamp, same as every capability. */
export function applyCreativeDirectorAnnotationPatch(
  board: CreativeDirectorBoard,
  patch: z.input<typeof creativeDirectorAnnotationPatchSchema>,
): { ok: true; board: CreativeDirectorBoard } | { ok: false; error: string } {
  const text = patch.text?.trim();
  if (!patch.targetItemId || !text) return { ok: false, error: "Yandé could not find a real item on this board worth annotating." };
  const index = Number(patch.targetItemId);
  if (!Number.isInteger(index) || index < 0 || index >= board.items.length) {
    return { ok: false, error: "That item no longer exists on this board." };
  }
  const newItem: BoardItem = { kind: "annotation", targetItemId: patch.targetItemId, text };
  const nextItems = [...board.items, newItem];
  const parsed = boardDraftSchema.safeParse({ title: board.title, items: nextItems });
  if (!parsed.success) return { ok: false, error: "That annotation would make this board invalid." };
  return { ok: true, board: { ...board, title: parsed.data.title, items: parsed.data.items } };
}

/**
 * The real, resource-scoped (board id) authorization check this capability needs — the second
 * capability on this interface to genuinely need `authorize`, after 3D's `immersive_space`.
 * Delegates to the exact same scoped-query pattern `app/api/studio/creative-director/boards/
 * route.ts`'s own GET/PATCH handlers already use: a personal board is scoped by owner id, a
 * business board by the caller's own currently-active business — not a new, parallel
 * permission mechanism. Returns the same honest, non-leaking "Board not found." wording those
 * routes already use for "doesn't exist or isn't yours", never a distinct message that would
 * itself leak which case applies.
 */
export async function authorizeCreativeDirectorBoardEdit(ctx: {
  supabase: SupabaseClient;
  userId: string;
  resourceId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const scope = await loadActiveWorkspaceScope(ctx.supabase, ctx.userId);
  let query = ctx.supabase.from("studio_creative_director_boards").select("id").eq("id", ctx.resourceId);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", ctx.userId);
  const { data } = await query.maybeSingle();
  if (!data) return { ok: false, error: "Board not found." };
  return { ok: true };
}
