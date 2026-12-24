import { NextResponse } from "next/server";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id } = await params;
  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Presets are not available in this environment." }, { status: 503 });
  // Scoped to the caller's own owner_id, never a client-supplied one — this can only ever
  // delete a preset the authenticated caller themselves saved.
  const { error, count } = await admin.from("creative_presets").delete({ count: "exact" }).eq("id", id).eq("owner_id", auth.user.id);
  if (error) return NextResponse.json({ error: "Could not delete this preset." }, { status: 500 });
  if (!count) return NextResponse.json({ error: "Preset not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
