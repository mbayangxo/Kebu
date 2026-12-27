import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { boardDraftSchema, boardFromRow, boardItemSchema } from "@/lib/studio/creative-director";

const columns = "id,owner_id,business_id,title,items,updated_at";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

/**
 * Creative Director's shared board — moodboards/references, annotations,
 * concepts, storyboards, shot lists, palettes, notes, reachable from
 * Builder, Studio and Code alike (this route is that one shared core).
 */
export async function GET() {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_creative_director_boards").select(columns).order("updated_at", { ascending: false }).limit(100);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query;
  if (error) return json({ error: "Creative Director boards are unavailable in this environment." }, 503);
  return json({ boards: (data ?? []).map(boardFromRow) });
}

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = boardDraftSchema.extend({
    review: z.object({ creator:z.uuid(), workspace:z.uuid().nullable() }).optional(),
  }).safeParse(await read(req));
  if (!parsed.success) return json({ error: "Check the board's title and items." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const review = parsed.data.review;
  if (review && (review.creator !== auth.user.id || review.workspace !== (scope.activeBusinessId ?? null)))
    return json({ error: "The active workspace changed. Return to the original workspace before saving." }, 409);
  const { data, error } = await auth.supabase
    .from("studio_creative_director_boards")
    .insert({ title: parsed.data.title, items: parsed.data.items, owner_id: auth.user.id, business_id: scope.activeBusinessId })
    .select(columns)
    .single();
  if (error || !data) return json({ error: "The board could not be created." }, 422);
  return json({ board: boardFromRow(data) }, 201);
}

const appendPayload = z.object({ id: z.uuid(), appendItem: boardItemSchema });

/** Appends one real item (a TAAR reference, an upload, an annotation, a concept, ...) to a board —
 * read-modify-write under the caller's own RLS row, so a concurrent append can race; acceptable for
 * a single-user planning board, not yet a CRDT. */
export async function PATCH(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = appendPayload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Check the board id and the item to add." }, 400);

  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let loadQuery = auth.supabase.from("studio_creative_director_boards").select(columns).eq("id", parsed.data.id);
  loadQuery = scope.activeBusinessId ? loadQuery.eq("business_id", scope.activeBusinessId) : loadQuery.is("business_id", null).eq("owner_id", auth.user.id);
  const { data: existing, error: loadError } = await loadQuery.maybeSingle();
  if (loadError || !existing) return json({ error: "Board not found." }, 404);

  if (existing.items?.length >= 500) return json({ error: "This board is full. Start a new board." }, 409);
  const nextItems = [...(existing.items ?? []), parsed.data.appendItem];
  const { data, error } = await auth.supabase.from("studio_creative_director_boards").update({ items: nextItems }).eq("id", parsed.data.id).eq("updated_at", existing.updated_at).select(columns).maybeSingle();
  if (error || !data) return json({ error: "The item could not be added." }, 409);
  return json({ board: boardFromRow(data) });
}
