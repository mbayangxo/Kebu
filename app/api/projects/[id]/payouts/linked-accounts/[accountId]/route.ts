import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { archiveLinkedPayoutAccount } from "@/lib/shop/seller-payouts";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; accountId: string }> };

/** Remove a saved payout destination (soft-delete — never affects past payout requests). */
export async function DELETE(req: Request, { params }: Params) {
  const originBlocked = assertSameOriginMutation(req);
  if (originBlocked) return originBlocked;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id: projectId, accountId } = await params;

  const access = await assertShopProjectAccess(auth.supabase, {
    userId: auth.user.id,
    email: auth.user.email,
    projectId,
    action: "shop-payouts",
  });
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });

  const result = await archiveLinkedPayoutAccount(access.db, projectId, accountId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ ok: true });
}
