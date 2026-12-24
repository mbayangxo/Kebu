import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { planAcceptedEntities, scriptBreakdownProposalSchema } from "@/lib/studio/script-intelligence";

const json = (data: object, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });

type Params = { params: Promise<{ id: string }> };

/**
 * Accept a Script Intelligence proposal: creates the real characters and
 * locations it named (the two with an unambiguous real-table target) under
 * the breakdown's production, then marks the breakdown accepted. A human
 * action, never automatic — the breakdown stays "proposed" until this is
 * called. Scenes/shot-list/lighting/wardrobe/props/VFX stay in the
 * proposal's own record for the department heads to action manually; they
 * have no single unambiguous destination table of their own yet.
 */
export async function POST(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return json({ error: "Invalid breakdown id." }, 400);

  const { data: breakdown, error: loadError } = await auth.supabase
    .from("studio_script_breakdowns")
    .select("id,status,proposal,production_id,owner_id,business_id")
    .eq("id", id)
    .maybeSingle();
  if (loadError || !breakdown) return json({ error: "Breakdown not found." }, 404);
  if (breakdown.status === "accepted") return json({ error: "This breakdown was already accepted." }, 409);
  if (!breakdown.production_id) return json({ error: "This breakdown has no production to accept into yet." }, 400);

  const proposal = scriptBreakdownProposalSchema.safeParse(breakdown.proposal);
  if (!proposal.success) return json({ error: "This breakdown's saved proposal is no longer valid." }, 422);
  const plan = planAcceptedEntities(proposal.data);

  const createdCharacters: { id: string; name: string }[] = [];
  for (const character of plan.characters) {
    const { data } = await auth.supabase
      .from("studio_characters")
      .insert({ production_id: breakdown.production_id, name: character.name, profile: character.profile, owner_id: breakdown.owner_id, business_id: breakdown.business_id })
      .select("id,name")
      .single();
    if (data) createdCharacters.push({ id: data.id, name: data.name });
  }
  const createdLocations: { id: string; name: string }[] = [];
  for (const location of plan.locations) {
    const { data } = await auth.supabase
      .from("studio_locations")
      .insert({ production_id: breakdown.production_id, name: location.name, profile: location.profile, owner_id: breakdown.owner_id, business_id: breakdown.business_id })
      .select("id,name")
      .single();
    if (data) createdLocations.push({ id: data.id, name: data.name });
  }

  await auth.supabase.from("studio_script_breakdowns").update({ status: "accepted" }).eq("id", id);
  return json({ accepted: true, createdCharacters, createdLocations });
}
