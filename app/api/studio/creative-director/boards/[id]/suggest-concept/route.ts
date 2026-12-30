import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { boardFromRow } from "@/lib/studio/creative-director";
import { yandeConfigured } from "@/lib/yande/gateway";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";
import { suggestYandeCreativeEdit } from "@/lib/yande/creative-tools";
import "@/lib/yande/creative-tools-registry";

const columns = "id,owner_id,business_id,title,items,updated_at";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

type Params = { params: Promise<{ id: string }> };

const payload = z.object({ instruction: z.string().trim().min(1).max(300) });

/**
 * Yandé's first board-CREATION capability (ledger D32/D45, queue #15) — bridges the
 * already-real `/analyze` call (which extracts a real `originalConceptDirection` from a
 * board's references but writes it nowhere) to a real, persisted board item: one plain-
 * language instruction in, one new `concept` item appended to the real board, same real
 * revalidation and RLS-backed access boundary the manual `PATCH .../boards` append already
 * uses. Routes through the shared creative-tool interface (lib/yande/creative-tools.ts) rather
 * than calling the AI gateway directly — this route's own job is only its HTTP contract
 * (auth/rate-limit/validation/response shape); authorization, prompt-building, the structured-
 * output call and merge-and-revalidate are the one shared mechanism every registered capability
 * now uses.
 *
 * Own route-level access check (the same scoped read `GET .../boards` already does) AND the
 * interface's own `authorize` hook both verify the caller can reach this specific board —
 * real defense-in-depth, not redundant: a future route built on this interface by an author who
 * forgets their own check still cannot bypass authorization through the shared interface.
 */
export async function POST(req: Request, { params }: Params) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Invalid board id." }, 400);

  const parsed = payload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Provide a real instruction for Yandé." }, 400);

  // Own scoped access check — identical shape to GET/PATCH's own query — before even reading
  // the board's current state.
  const scope = await loadActiveWorkspaceScope(supabase, user.id);
  let loadQuery = supabase.from("studio_creative_director_boards").select(columns).eq("id", id);
  loadQuery = scope.activeBusinessId ? loadQuery.eq("business_id", scope.activeBusinessId) : loadQuery.is("business_id", null).eq("owner_id", user.id);
  const { data: existing, error: loadError } = await loadQuery.maybeSingle();
  if (loadError || !existing) return json({ error: "Board not found." }, 404);
  if ((existing.items?.length ?? 0) >= 500) return json({ error: "This board is full. Start a new board." }, 409);

  // Checked only once real access, input and board state are all confirmed — never signal
  // whether Yandé's AI provider is configured to a caller who isn't authorized to reach this
  // board in the first place.
  if (!yandeConfigured()) return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);

  const ai = await isAiEnabledForCaller({ supabase, userId: user.id, requireConfirmedPreference: true });
  if (!ai.enabled) return json({ error: "Confirm AI is enabled in Account settings to use Yandé." }, 403);

  try {
    const result = await suggestYandeCreativeEdit({
      capability: "creative_director_concept",
      userId: user.id,
      state: boardFromRow(existing),
      instruction: parsed.data.instruction,
      resourceId: id,
      supabase,
    });
    if (!result.ok) return json({ error: result.error }, 422);

    const { data, error } = await supabase
      .from("studio_creative_director_boards")
      .update({ items: result.state.items })
      .eq("id", id)
      .eq("updated_at", existing.updated_at)
      .select(columns)
      .maybeSingle();
    if (error || !data) return json({ error: "The concept could not be saved — the board changed in the meantime. Try again." }, 409);
    return json({ board: boardFromRow(data) });
  } catch {
    return json({ error: "Yandé couldn't suggest a concept right now. Try again in a moment." }, 502);
  }
}
