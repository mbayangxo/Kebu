import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { assertProjectProductAccess } from "@/lib/create/assert-project-access";

export const dynamic = "force-dynamic";
const identifiers = z.object({ id: z.uuid(), productId: z.uuid() });

export async function GET(_request: Request, { params }: {
  params: Promise<{ id: string; productId: string }>;
}) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const identifiersResult = identifiers.safeParse(await params);
  if (!identifiersResult.success) {
    return NextResponse.json({ error: "Invalid product identifier." }, { status: 400 });
  }

  const { id: projectId, productId } = identifiersResult.data;
  const access = await assertProjectProductAccess(auth.supabase, projectId, auth.user.id);
  if (!access.ok) return NextResponse.json({ error: "Product not found." }, { status: 404 });

  const product = await auth.supabase.from("project_products").select("id")
    .eq("project_id", projectId).eq("id", productId).maybeSingle();
  if (product.error) {
    return NextResponse.json({ error: "Could not load stock history." }, { status: 500 });
  }
  if (!product.data) return NextResponse.json({ error: "Product not found." }, { status: 404 });

  const { data, error } = await auth.supabase.from("shop_stock_movements")
    .select("id, previous_tracking, current_tracking, previous_quantity, current_quantity, recorded_at")
    .eq("project_id", projectId).eq("product_id", productId)
    .order("recorded_at", { ascending: false }).order("id", { ascending: false }).limit(25);
  if (error) return NextResponse.json({ error: "Could not load stock history." }, { status: 500 });
  return NextResponse.json({ movements: data });
}
