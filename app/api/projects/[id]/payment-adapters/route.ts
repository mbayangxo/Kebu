import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { shopPaymentAdapterStatus } from "@/lib/payments/registry";
import { assertProjectEditorAccess } from "@/lib/create/project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Which live PSPs are configured on the server (no secrets) — owner or an admin seat only. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId } = await params;

  const access = await assertProjectEditorAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    select: "id, owner_id",
    action: "payment-adapters",
    // Reveals which payment processors are live — financial/security configuration,
    // same tier as billing, not a plain editor's business.
    minimumRole: "admin",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }

  return NextResponse.json({ adapters: shopPaymentAdapterStatus() });
}
