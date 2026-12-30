import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { characterFromRow, characterProfileSchema } from "@/lib/studio/film-creative-direction";

const columns = "id,production_id,owner_id,business_id,name,profile";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

/**
 * Character Visual Bible — permanent per-character profiles (appearance,
 * personality, wardrobe, hair/makeup/beauty, accessories, body language,
 * signature colours, visual evolution). Per-scene/shot styling is a separate
 * concern (see /api/studio/film/assignments) — this route owns the
 * character's own permanent record, scoped to one production.
 */
export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const productionId = new URL(req.url).searchParams.get("productionId");
  if (!productionId) return json({ error: "Provide productionId." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_characters").select(columns).eq("production_id", productionId).order("name").limit(200);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query;
  if (error) return json({ error: "Characters are unavailable in this environment." }, 503);
  return json({ characters: (data ?? []).map(characterFromRow) });
}

const createPayload = z.object({
  productionId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  profile: characterProfileSchema.partial().default({}),
});

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = createPayload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Check the character's name and production." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const { data, error } = await auth.supabase
    .from("studio_characters")
    .insert({
      production_id: parsed.data.productionId,
      name: parsed.data.name,
      profile: characterProfileSchema.parse(parsed.data.profile),
      owner_id: auth.user.id,
      business_id: scope.activeBusinessId,
    })
    .select(columns)
    .single();
  if (error || !data) return json({ error: "The character could not be created. Check that the production is yours and is a real root node." }, 422);
  return json({ character: characterFromRow(data) }, 201);
}

const updatePayload = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(160).optional(),
  profile: characterProfileSchema.partial().optional(),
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
  if (rest.name !== undefined) values.name = rest.name;
  if (rest.profile !== undefined) values.profile = rest.profile;

  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_characters").update(values).eq("id", id);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query.select(columns).maybeSingle();
  if (error || !data) return json({ error: "The character could not be updated. Reload and check workspace access." }, 409);
  return json({ character: characterFromRow(data) });
}
