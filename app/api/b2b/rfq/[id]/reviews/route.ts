import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";

const input = z.object({
  revision: z.int().min(0),
  item: z.enum(["sample", "artwork", "handoff"]),
  action: z.enum(["request", "submit", "revise", "approve", "release"]),
  note: z.string().trim().min(5).max(500),
}).strict();

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const blocked = assertSameOriginMutation(req) ?? builderRateLimit(req);
  if (blocked) return blocked;
  const { id } = await params;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !z.uuid().safeParse(id).success)
    return NextResponse.json({ error: "Check the review and enter 5–500 characters." }, { status: 400 });
  const { revision, item, action, note } = parsed.data;
  const { data, error } = await db.rpc("askaan_review_production", {
    p_thread: id, p_revision: revision, p_item: item, p_action: action, p_note: note,
  });
  if (!error) return NextResponse.json({ revision: data }, { status: 201 });
  if (error.code === "42501") return NextResponse.json({
    error: "An authorized manager must act for this business. A different person must review each submission.",
  }, { status: 403 });
  if (["40001", "P0001", "23505"].includes(error.code)) return NextResponse.json({
    error: "This action is no longer available. Refresh the history before continuing.",
  }, { status: 409 });
  return NextResponse.json({ error: "Production review unavailable. Refresh before retrying." }, { status: 503 });
}
