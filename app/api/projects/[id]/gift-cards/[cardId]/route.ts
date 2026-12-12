import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { mapGiftCard, type GiftCardRow } from "@/lib/shop/gift-cards";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";
import { z } from "zod";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; cardId: string }> };

const patchSchema = z.object({
  status: z.enum(["active", "disabled"]),
});

/** Merchant disable / re-enable a gift card (C6). */
export async function PATCH(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: projectId, cardId } = await params;

  const access = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId,
    action: "gift-card-patch",
  });
  if (!access) return NextResponse.json({ error: "Project not found." }, { status: 404 });
  const db = access.db;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid status." }, { status: 400 });
  }

  const { data: existing } = await db
    .from("shop_gift_cards")
    .select("*")
    .eq("id", cardId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!existing) return NextResponse.json({ error: "Gift card not found." }, { status: 404 });
  if (existing.status === "depleted") {
    return NextResponse.json({ error: "Depleted cards cannot be re-enabled." }, { status: 400 });
  }

  const { data, error } = await db
    .from("shop_gift_cards")
    .update({
      status: parsed.data.status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", cardId)
    .eq("project_id", projectId)
    .select("*")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Could not update gift card." }, { status: 500 });
  }

  return NextResponse.json({ giftCard: mapGiftCard(data as GiftCardRow) });
}
