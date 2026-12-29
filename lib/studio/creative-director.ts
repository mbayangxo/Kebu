import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { taarReferenceSchema } from "@/lib/studio/taar-import";

/**
 * Creative Director / Business Creative Hub (roadmap §3) — one shared
 * creative-planning workspace, reachable from Builder, Studio and Code
 * alike (the core data model lives here; each surface renders the same
 * real board rather than keeping its own copy). Freeform moodboards,
 * references, annotations, concepts, storyboards, shot lists, colour
 * palettes and production-planning notes, supporting both TAAR imports and
 * direct user uploads.
 *
 * Persistence: supabase/migrations/20261224100000_studio_creative_director.sql
 * (one board row per workspace creative session, `items` a real jsonb array
 * — see that file's own comment for why this stays one table rather than
 * six).
 */

// taarReferenceSchema is itself a refined discriminated union (kind: "reference" | "asset"), so it
// can't be nested directly as one branch of another z.discriminatedUnion — it's used as its own
// real item type instead, alongside the other Creative Director item kinds below, combined with
// a plain z.union (boardItemSchema) rather than a single discriminatedUnion.
export const annotationItemSchema = z.object({ kind: z.literal("annotation"), targetItemId: z.string().trim().min(1).max(100), text: z.string().trim().min(1).max(2000) });
export const conceptItemSchema = z.object({ kind: z.literal("concept"), title: z.string().trim().min(1).max(160), description: z.string().trim().max(2000) });
export const storyboardFrameItemSchema = z.object({ kind: z.literal("storyboard"), order: z.number().int().min(0).max(999), description: z.string().trim().max(1000), imageUrl: z.string().trim().max(2000).optional() });
export const shotListItemSchema = z.object({ kind: z.literal("shot"), description: z.string().trim().min(1).max(500), shotType: z.string().trim().max(80).default("") });
export const colorPaletteItemSchema = z.object({ kind: z.literal("palette"), colors: z.array(z.string().trim().max(40)).min(1).max(20) });
export const productionNoteItemSchema = z.object({ kind: z.literal("note"), text: z.string().trim().min(1).max(2000) });

export const boardItemSchema = z.union([
  taarReferenceSchema,
  annotationItemSchema,
  conceptItemSchema,
  storyboardFrameItemSchema,
  shotListItemSchema,
  colorPaletteItemSchema,
  productionNoteItemSchema,
]);
export type BoardItem = z.infer<typeof boardItemSchema>;

export const boardDraftSchema = z.object({
  title: z.string().trim().min(1).max(160).default("Untitled board"),
  items: z.array(boardItemSchema).max(500).default([]),
});
export type BoardDraft = z.infer<typeof boardDraftSchema>;

export type CreativeDirectorBoard = BoardDraft & { id: string; ownerId: string; businessId: string | null };

export function selectWorkspaceBoards(supabase: SupabaseClient, userId: string, businessId: string | null) {
  const query = supabase.from("studio_creative_director_boards")
    .select("id,owner_id,business_id,title,items,updated_at");
  return businessId ? query.eq("business_id", businessId) : query.is("business_id", null).eq("owner_id", userId);
}

export function boardFromRow(row: Record<string, unknown>): CreativeDirectorBoard {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    businessId: (row.business_id as string | null) ?? null,
    title: String(row.title),
    items: (row.items as BoardItem[]) ?? [],
  };
}

/** Adds one item to a board's real item list — append-only "version history" for the board is
 * just its own natural growth; nothing already there is ever removed by this helper. */
export function appendBoardItem(board: CreativeDirectorBoard, item: BoardItem): BoardItem[] {
  return [...board.items, item];
}

export function countByKind(items: BoardItem[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[item.kind] = (counts[item.kind] ?? 0) + 1;
  return counts;
}
