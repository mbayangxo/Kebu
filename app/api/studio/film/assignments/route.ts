import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { stylingOverrideSchema } from "@/lib/studio/film-creative-direction";

const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
async function read(req: Request): Promise<unknown> { try { return await req.json(); } catch { return null; } }

/**
 * Per-scene/shot styling for a character or location — "individual styling
 * per scene/shot" (roadmap §1's Character Visual Bible bullet), without
 * duplicating the character/location's own permanent profile. RLS rides on
 * the target node's own workspace (see the migration); the real
 * cross-production guard trigger rejects assigning a character/location
 * from a different production than the node's own.
 */
const payload = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("character"), nodeId: z.uuid(), characterId: z.uuid(), stylingOverride: stylingOverrideSchema, continuityNotes: z.string().trim().max(2000).default("") }),
  z.object({ kind: z.literal("location"), nodeId: z.uuid(), locationId: z.uuid(), stylingOverride: stylingOverrideSchema, continuityNotes: z.string().trim().max(2000).default("") }),
]);

export async function POST(req: Request) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const parsed = payload.safeParse(await read(req));
  if (!parsed.success) return json({ error: "Check the node, character/location and styling override." }, 400);

  if (parsed.data.kind === "character") {
    const { data, error } = await auth.supabase
      .from("studio_character_assignments")
      .upsert({ node_id: parsed.data.nodeId, character_id: parsed.data.characterId, styling_override: parsed.data.stylingOverride, continuity_notes: parsed.data.continuityNotes }, { onConflict: "node_id,character_id" })
      .select("id,node_id,character_id,styling_override,continuity_notes")
      .single();
    if (error || !data) return json({ error: "The character could not be assigned — check it belongs to the node's own production." }, 422);
    return json({ assignment: { id: data.id, nodeId: data.node_id, characterId: data.character_id, stylingOverride: data.styling_override, continuityNotes: data.continuity_notes } }, 201);
  }

  const { data, error } = await auth.supabase
    .from("studio_location_assignments")
    .upsert({ node_id: parsed.data.nodeId, location_id: parsed.data.locationId, styling_override: parsed.data.stylingOverride, continuity_notes: parsed.data.continuityNotes }, { onConflict: "node_id,location_id" })
    .select("id,node_id,location_id,styling_override,continuity_notes")
    .single();
  if (error || !data) return json({ error: "The location could not be assigned — check it belongs to the node's own production." }, 422);
  return json({ assignment: { id: data.id, nodeId: data.node_id, locationId: data.location_id, stylingOverride: data.styling_override, continuityNotes: data.continuity_notes } }, 201);
}
