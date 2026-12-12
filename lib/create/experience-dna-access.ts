import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";

/**
 * Deliberately owner-only — NOT an oversight left over from before project_members existed.
 *
 * Unlike the Shop/commerce routes (lib/create/project-access.ts), the experience-dna /
 * experience-engine feature's authorization is not only enforced here: it is baked into
 * SECURITY INVOKER SQL functions and RLS policies that hard-code `owner_id = auth.uid()`
 * independent of this application-layer check:
 *   - public.save_project_experience_dna (owner_id=v_user, supabase/migrations/20261009040802_experience_dna.sql)
 *   - public.apply_experience_plan (owner_id=auth.uid(), supabase/migrations/20261009083046_experience_engine.sql)
 *   - RLS policies experience_read / experience_insert / experience_update on
 *     project_experience_dna, all keyed to owner_id=auth.uid()
 * Loosening only this function to assertProjectEditorAccess would be a cosmetic fix: a
 * project_members admin/editor collaborator would still get "Site not found" / 503 from
 * the RPC calls themselves. Making this real for collaborators needs a coordinated
 * migration (teach those functions and RLS policies about public.can_access_project(),
 * which already exists for exactly this purpose — see 20260920033000_project_tenancy_authorization.sql)
 * plus re-validating the AI-usage reservation/attribution semantics. That is a distinct,
 * carefully-tested change, not a batch find/replace, so it is intentionally not done in
 * this pass — see the collaborator-access branch's final report.
 */
export async function authorizeExperienceProject(projectId: string) {
  const auth = await requireUser();
  if ("error" in auth) return { error: auth.error };
  if (!z.string().uuid().safeParse(projectId).success) return { error: NextResponse.json({ error: "Invalid site." }, { status: 400 }) };
  const project = await auth.supabase.from("projects").select("id").eq("id", projectId).eq("owner_id", auth.user.id).maybeSingle();
  if (project.error) return { error: NextResponse.json({ error: "Could not check this site. Retry." }, { status: 503 }) };
  if (!project.data) return { error: NextResponse.json({ error: "Only the site owner can manage private site direction." }, { status: 404 }) };
  return auth;
}
