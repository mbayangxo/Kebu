import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * List the email subscribers a project's site has collected — e.g. through its
 * "Email list" (newsletter) section, which posts to
 * /api/projects/[id]/newsletter/subscribe. Scoped by business (matching that route's
 * own `onConflict: "business_id,email"` dedup key), not just this one project, so a
 * business with several sites sees one combined list. Unsubscribed addresses are
 * excluded — this list is for sending, not a record of who ever signed up.
 */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "newsletter-list",
  });

  if (!access?.project.business_id) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = access.db;
  const project = access.project;

  const { data, error } = await db
    .from("business_email_subscribers")
    .select("email, name, source, created_at")
    .eq("business_id", project.business_id)
    .is("unsubscribed_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json(
      {
        error: error.message?.includes("does not exist")
          ? "Apply migration 025_profiles_avatars_and_email_campaigns.sql."
          : "Could not load subscribers.",
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ subscribers: data ?? [] });
}
