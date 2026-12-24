import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import {
  isValidChildLevel,
  nodeDraftToRow,
  nodeFromRow,
  productionNodeDraftSchema,
  visualBibleSchema,
  type ProductionLevel,
} from "@/lib/studio/film-creative-direction";

const columns = "id,parent_id,owner_id,business_id,level,title,order_key,visual_bible";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { return null; }
}

/**
 * Film Creative Direction's production hierarchy (production -> season ->
 * episode -> scene -> shot). GET lists either a production's whole tree
 * (?productionId=) or one node's direct children (?parentId=); POST creates
 * a node. Workspace-scoped like every other Studio resource — RLS and the
 * real hierarchy-level trigger (supabase/migrations/20261224090000_*) do the
 * actual enforcement; this route validates shape and reports their errors
 * plainly rather than re-deriving the rules.
 */
export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const url = new URL(req.url);
  const productionId = url.searchParams.get("productionId");
  const parentId = url.searchParams.get("parentId");
  if (!productionId && !parentId) return json({ error: "Provide productionId or parentId." }, 400);

  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_production_nodes").select(columns).order("order_key").limit(500);
  query = parentId ? query.eq("parent_id", parentId) : query.or(`id.eq.${productionId},parent_id.eq.${productionId}`);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query;
  if (error) return json({ error: "The production hierarchy is unavailable in this environment." }, 503);
  return json({ nodes: (data ?? []).map(nodeFromRow) });
}

const createPayload = z.object({
  parentId: z.uuid().nullable(),
  draft: productionNodeDraftSchema,
});

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = createPayload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Check the node's level, title and parent." }, 400);
  const { parentId, draft } = parsed.data;

  let parentLevel: ProductionLevel | null = null;
  if (parentId) {
    const { data: parent } = await auth.supabase.from("studio_production_nodes").select("level").eq("id", parentId).maybeSingle();
    if (!parent) return json({ error: "Parent node not found or not yours to edit." }, 404);
    parentLevel = parent.level as ProductionLevel;
  }
  if (!isValidChildLevel(parentLevel, draft.level)) {
    return json({ error: `A ${draft.level} may not be the child of ${parentLevel ?? "nothing"}.` }, 400);
  }

  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const { data, error } = await auth.supabase
    .from("studio_production_nodes")
    .insert({ ...nodeDraftToRow(draft), parent_id: parentId, owner_id: auth.user.id, business_id: scope.activeBusinessId })
    .select(columns)
    .single();
  if (error || !data) return json({ error: "The node could not be created. Check workspace access and the parent's level." }, 422);
  return json({ node: nodeFromRow(data) }, 201);
}

const updatePayload = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(160).optional(),
  // Deliberately the plain (default-free) visualBibleSchema here, not
  // productionNodeDraftSchema's own field — that one carries a `.default({})`
  // which .optional() does not suppress for a genuinely absent key (Zod
  // still applies the inner default), which would make "nothing to update"
  // unreachable since visualBible would never actually be undefined.
  visualBible: visualBibleSchema.optional(),
  orderKey: z.string().trim().min(1).max(40).optional(),
});

export async function PATCH(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = updatePayload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Invalid update." }, 400);
  const { id, ...rest } = parsed.data;
  if (!Object.keys(rest).length) return json({ error: "Nothing to update." }, 400);

  const values: Record<string, unknown> = {};
  if (rest.title !== undefined) values.title = rest.title;
  if (rest.visualBible !== undefined) values.visual_bible = rest.visualBible;
  if (rest.orderKey !== undefined) values.order_key = rest.orderKey;

  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_production_nodes").update(values).eq("id", id);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query.select(columns).maybeSingle();
  if (error || !data) return json({ error: "The node could not be updated. Reload and check workspace access." }, 409);
  return json({ node: nodeFromRow(data) });
}
