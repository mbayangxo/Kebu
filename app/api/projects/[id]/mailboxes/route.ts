import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Mailboxes this shop's owner/team can route Yande forwards to: this project's
 * business mailboxes (shipping@, support@, ...) plus the owner's own personal
 * Kebu Mail mailbox. Scoped to the project itself — not the caller's currently
 * "active" Kebu mode — so a shop under a different business than the one the
 * user happens to be switched into still lists its real mailboxes.
 */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;

  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    return NextResponse.json({ error: "Invalid project id." }, { status: 400 });
  }

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: id,
    action: "mailboxes.list",
  });
  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = dbForProjectAccess(supabase, access.via);

  const { data: project } = await db
    .from("projects")
    .select("id, owner_id, business_id")
    .eq("id", id)
    .maybeSingle();
  if (!project) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  const businessMailboxes = project.business_id
    ? await supabase
        .from("mailboxes")
        .select("id, address, display_name, mailbox_type")
        .eq("business_id", project.business_id)
        .eq("is_active", true)
        .order("created_at", { ascending: true })
    : { data: [] as { id: string; address: string; display_name: string; mailbox_type: string }[] };

  const personalMailbox = await supabase
    .from("mailboxes")
    .select("id, address, display_name, mailbox_type")
    .eq("owner_user_id", project.owner_id)
    .eq("mailbox_type", "personal")
    .eq("is_active", true);

  const mailboxes = [...(businessMailboxes.data ?? []), ...(personalMailbox.data ?? [])];

  return NextResponse.json({ mailboxes });
}
