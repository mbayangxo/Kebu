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

// Sibling of ../suggest-concept/route.ts — same board, same real access check, same
// AI-configured-check-after-authorization ordering, a different item kind
// (lib/yande/creative-director-board-edit.ts's "creative_director_annotation").
const columns = "id,owner_id,business_id,title,items,updated_at";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

type Params = { params: Promise<{ id: string }> };
const payload = z.object({ instruction: z.string().trim().min(1).max(300) });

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

  // Independent real access check, same pattern as every other capability's own route — the
  // shared interface's authorize() hook re-checks this same thing below, never relied on alone.
  const scope = await loadActiveWorkspaceScope(supabase, user.id);
  let loadQuery = supabase.from("studio_creative_director_boards").select(columns).eq("id", id);
  loadQuery = scope.activeBusinessId ? loadQuery.eq("business_id", scope.activeBusinessId) : loadQuery.is("business_id", null).eq("owner_id", user.id);
  const { data: existing, error: loadError } = await loadQuery.maybeSingle();
  if (loadError || !existing) return json({ error: "Board not found." }, 404);
  if ((existing.items?.length ?? 0) === 0) return json({ error: "Add at least one item to this board before asking Yandé to annotate one." }, 409);
  if ((existing.items?.length ?? 0) >= 500) return json({ error: "This board is full. Start a new board." }, 409);

  // Checked only AFTER the real access check above succeeds, so an unauthorized caller never
  // learns whether Yandé is configured in this environment.
  if (!yandeConfigured()) return json({ error: "Yande is not connected to an AI provider in this environment." }, 503);

  const ai = await isAiEnabledForCaller({ supabase, userId: user.id, requireConfirmedPreference: true });
  if (!ai.enabled) return json({ error: "Confirm AI is enabled in Account settings to use Yandé." }, 403);

  try {
    const result = await suggestYandeCreativeEdit({
      capability: "creative_director_annotation",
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
    if (error || !data) return json({ error: "The annotation could not be saved — the board changed in the meantime. Try again." }, 409);
    return json({ board: boardFromRow(data) });
  } catch {
    return json({ error: "Yandé couldn't suggest an annotation right now. Try again in a moment." }, 502);
  }
}
