import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const id = z.uuid().safeParse((await params).id);
  const input = z.object({ email: z.string().trim().max(254).email() }).strict()
    .safeParse(await req.json().catch(() => null));
  if (!id.success || !input.success) return Response.json({ error: "Enter a valid invitee email." }, { status: 400 });

  const { supabase, user } = auth;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  const owned = supabase.from("studio_campaign_projects").select("id")
    .eq("id", id.data).eq("owner_id", user.id);
  const { data: campaign, error } = await (workspace.activeBusinessId
    ? owned.eq("business_id", workspace.activeBusinessId)
    : owned.is("business_id", null)).maybeSingle();
  if (error) return Response.json({ error: "Campaign lookup unavailable." }, { status: 503 });
  if (!campaign) return Response.json({ error: "Campaign not found." }, { status: 404 });
  const email = input.data.email.toLowerCase();
  if (email === user.email?.toLowerCase()) return Response.json({ error: "Invite a contributor outside your account." }, { status: 400 });
  const { data: invite, error: savedError } = await createAdminClient().from("studio_ugc_invitations")
    .insert({ campaign_id: id.data, invited_email: email }).select("id, expires_at").single();
  if (savedError || !invite) return Response.json({ error: "Invitation storage unavailable." }, { status: 503 });
  return Response.json({
    path: `/studio/campaigns/${id.data}/ugc-submit?invite=${invite.id}`,
    expiresAt: invite.expires_at,
  }, { status: 201, headers: { "Cache-Control": "private, no-store" } });
}
