import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { creativePresetPayloadSchema } from "@/lib/creative-core";

export const dynamic = "force-dynamic";

/**
 * A creator's own saved library of reusable animation/effect presets (item 12's underlying
 * mechanism) — private to its owner; the Asset Marketplace agent's own listing/discovery layer
 * reads from this table separately rather than this route deciding visibility or categorisation.
 * Service-role only at the DB layer (matches studio_ai_media_jobs's own convention): every query
 * here is scoped to the authenticated caller's own owner_id, never a client-supplied one.
 */
export async function GET(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Presets are not available in this environment." }, { status: 503 });
  const { data, error } = await admin
    .from("creative_presets")
    .select("id,name,source_type,payload,created_at")
    .eq("owner_id", auth.user.id)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return NextResponse.json({ error: "Could not load saved presets." }, { status: 500 });
  return NextResponse.json({ presets: data ?? [] });
}

const createPayload = z.object({
  name: z.string().trim().min(1).max(80),
  sourceType: z.string().min(1).max(64),
  preset: creativePresetPayloadSchema,
});

export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  const auth = await requireUser();
  if ("error" in auth) return auth.error;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = createPayload.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });

  const admin = createServiceClient();
  if (!admin) return NextResponse.json({ error: "Presets are not available in this environment." }, { status: 503 });
  const { data, error } = await admin
    .from("creative_presets")
    .insert({ owner_id: auth.user.id, name: parsed.data.name, source_type: parsed.data.sourceType, payload: parsed.data.preset })
    .select("id,name,source_type,payload,created_at")
    .single();
  if (error || !data) return NextResponse.json({ error: "Could not save this preset." }, { status: 500 });
  return NextResponse.json({ preset: data }, { status: 201 });
}
