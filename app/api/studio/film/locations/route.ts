import { z } from "zod";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { locationFromRow, locationProfileSchema } from "@/lib/studio/film-creative-direction";

const columns = "id,production_id,owner_id,business_id,name,profile";
const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

/**
 * Production Design's location visual bibles — permanent per-location
 * profiles (description, architecture, materials, reference photos,
 * environmental styling), scoped to one production. The Film-specific face
 * of Set & World Development (roadmap §12) — same shape, same archives.
 */
export async function GET(req: Request) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const productionId = new URL(req.url).searchParams.get("productionId");
  if (!productionId) return json({ error: "Provide productionId." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  let query = auth.supabase.from("studio_locations").select(columns).eq("production_id", productionId).order("name").limit(200);
  query = scope.activeBusinessId ? query.eq("business_id", scope.activeBusinessId) : query.is("business_id", null).eq("owner_id", auth.user.id);
  const { data, error } = await query;
  if (error) return json({ error: "Locations are unavailable in this environment." }, 503);
  return json({ locations: (data ?? []).map(locationFromRow) });
}

const createPayload = z.object({
  productionId: z.uuid(),
  name: z.string().trim().min(1).max(160),
  profile: locationProfileSchema.partial().default({}),
});

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = createPayload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Check the location's name and production." }, 400);
  const scope = await loadActiveWorkspaceScope(auth.supabase, auth.user.id);
  const { data, error } = await auth.supabase
    .from("studio_locations")
    .insert({
      production_id: parsed.data.productionId,
      name: parsed.data.name,
      profile: locationProfileSchema.parse(parsed.data.profile),
      owner_id: auth.user.id,
      business_id: scope.activeBusinessId,
    })
    .select(columns)
    .single();
  if (error || !data) return json({ error: "The location could not be created. Check that the production is yours and is a real root node." }, 422);
  return json({ location: locationFromRow(data) }, 201);
}
