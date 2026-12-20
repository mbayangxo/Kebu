import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const { id } = await params;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = z.object({ batchId: z.uuid() }).strict().safeParse(await req.json().catch(() => null));
  if (!parsed.success || !z.uuid().safeParse(id).success)
    return NextResponse.json({ error: "Choose a planned batch." }, { status: 400 });
  const { error } = await db.rpc("askaan_assign_batch", { p_thread: id, p_batch: parsed.data.batchId });
  if (!error) return NextResponse.json({ assigned: true }, { status: 201 });
  if (error.code === "42501")
    return NextResponse.json({ error: "Only a supplier manager can assign production." }, { status: 403 });
  if (["23505", "P0001"].includes(error.code))
    return NextResponse.json({ error: "The batch or offer is no longer available. Refresh to check." }, { status: 409 });
  return NextResponse.json({ error: "Assignment unavailable. Refresh before retrying." }, { status: 503 });
}
