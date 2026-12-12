import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { getShopCustomerProfile } from "@/lib/shop/customer-profiles";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; key: string }> };

/** One customer profile + transaction history for this shop. */
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, key: rawKey } = await params;

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "customer-profile",
  });

  if (!access) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const db = access.db;

  const customerKey = decodeURIComponent(rawKey || "");
  // Allow e%3Aemail or e:email
  if (!customerKey.startsWith("e:") && !customerKey.startsWith("p:")) {
    return NextResponse.json({ error: "Invalid customer key." }, { status: 400 });
  }

  const result = await getShopCustomerProfile(db, {
    projectId,
    customerKey,
  });

  if (result.error && !result.profile) {
    return NextResponse.json(
      {
        error: result.error.includes("054")
          ? "Apply 054_shop_fulfillment_customers.sql for customer profiles."
          : result.error,
      },
      { status: 500 },
    );
  }

  return NextResponse.json({ profile: result.profile });
}
