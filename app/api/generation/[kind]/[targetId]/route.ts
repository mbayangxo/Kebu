import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { aiRateLimit } from "@/lib/api-guard";
import { createServiceClient } from "@/lib/opportunity/admin";
import { targetSchema, startSchema, type GenerationRun, type PipelineData } from "@/lib/generation/contracts";
import { loadGenerationTarget } from "@/lib/generation/targets";
import { generationHash } from "@/lib/generation/hash";
import { fetchReferenceImages } from "@/lib/generation/reference-images";
import { renderWebsiteUrlReference } from "@/lib/generation/website-url-reference";
import { extractVideoReferenceFrames } from "@/lib/generation/video-reference";
import { generationView, generationReadiness, scheduleGeneration, privateHeaders, boundedGenerationJson, unavailableGeneration } from "@/lib/generation/api";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
type Params = { params: Promise<{ kind: string; targetId: string }> };
export async function GET(_req: Request, { params }: Params) {
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const p = await params, kind = targetSchema.safeParse(p.kind);
  if (!kind.success || !z.string().uuid().safeParse(p.targetId).success) return NextResponse.json({ error: "Invalid creation." }, { status: 400 });
  const result = await auth.supabase.from("creative_generation_runs").select("*").eq("actor_id", auth.user.id).eq("target_kind", kind.data).eq("target_id", p.targetId).order("created_at", { ascending: false }).limit(12);
  if (result.error) return unavailableGeneration();
  return NextResponse.json({ ...generationReadiness(), runs: (result.data ?? []).map(row => generationView(row as GenerationRun)) }, { headers: privateHeaders });
}
export async function POST(req: NextRequest, { params }: Params) {
  const blocked = assertSameOriginMutation(req); if (blocked) return blocked;
  const limited = aiRateLimit(req); if (limited) return limited;
  const auth = await requireUser(); if ("error" in auth) return auth.error;
  const p = await params, kind = targetSchema.safeParse(p.kind);
  if (!kind.success || !z.string().uuid().safeParse(p.targetId).success) return NextResponse.json({ error: "Invalid creation." }, { status: 400 });
  let input: z.infer<typeof startSchema>;
  try { input = startSchema.parse(await boundedGenerationJson(req)); } catch { return NextResponse.json({ error: "Check the brief and repair limit." }, { status: 400 }); }
  if (!generationReadiness().configured) return unavailableGeneration();
  const admin = createServiceClient(); if (!admin) return unavailableGeneration();
  try {
    const target = await loadGenerationTarget(auth.supabase, kind.data, p.targetId, auth.user.id, true, input.brief.mode);
    let reference: unknown;
    if (input.basedOnRunId) {
      const previous = await auth.supabase.from("creative_generation_runs").select("*").eq("id", input.basedOnRunId).eq("actor_id", auth.user.id).eq("target_kind", kind.data).eq("target_id", p.targetId).maybeSingle();
      if (previous.error || !previous.data?.data?.candidate) return NextResponse.json({ error: "That candidate is unavailable." }, { status: 404 });
      reference = previous.data.data.candidate;
    }
    // Visual Reference Intelligence: the customer's own already-uploaded
    // screenshot/photo URLs (e.g. from /api/create/draft-photos) are
    // fetched server-side, through the one trusted-media-host allowlist,
    // and attached as real provider vision input — never a thrown error for
    // an unusable reference, so a usable subset can still proceed.
    let referenceImages: PipelineData["referenceImages"];
    const referenceWarnings: string[] = [];
    if (input.referenceImageUrls?.length || input.referenceWebsiteUrl || input.referenceVideoUrl) {
      const combinedImages: NonNullable<PipelineData["referenceImages"]> = [];
      if (input.referenceImageUrls?.length) {
        const fetched = await fetchReferenceImages(input.referenceImageUrls);
        combinedImages.push(...fetched.images);
        referenceWarnings.push(...fetched.warnings);
      }
      // Website-URL-as-reference: a real, live third-party page, rendered
      // into screenshots — a materially different operation from the
      // customer's-own-upload fetch above (spec §3/§7's own audit note).
      // Shares the same combined 4-image total cap, never a second,
      // uncapped reference source.
      if (input.referenceWebsiteUrl && combinedImages.length < 4) {
        const rendered = await renderWebsiteUrlReference(input.referenceWebsiteUrl);
        combinedImages.push(...rendered.images.slice(0, 4 - combinedImages.length));
        referenceWarnings.push(...rendered.warnings);
      }
      // Video-based animation reference: real extracted frames, not a
      // reconstructed animation — see lib/generation/video-reference.ts's
      // own honest scope note. Shares the same combined 4-image cap.
      if (input.referenceVideoUrl && combinedImages.length < 4) {
        const extracted = await extractVideoReferenceFrames(input.referenceVideoUrl);
        combinedImages.push(...extracted.images.slice(0, 4 - combinedImages.length));
        referenceWarnings.push(...extracted.warnings);
      }
      if (combinedImages.length) referenceImages = combinedImages;
    }
    const data: PipelineData = { base: target.base, source: target.source, profile: target.profile, savedDirection: target.savedDirection, ...(reference ? { reference } : {}), ...(referenceImages ? { referenceImages } : {}), brief: input.brief, repairs: 0, calls: 0,
      maxCalls: input.brief.mode === "inspect" ? Math.ceil((target.base.pages.length)/2) : 2 + Math.ceil(Math.min(input.brief.pageLimit, kind.data === "builder" ? 12 : 20)/2) * (1 + input.brief.maxRepairs) + input.brief.maxRepairs, history: [], usage: [],
      ...(input.brief.mode === "inspect" ? { candidate: { document: target.base } } : {}) };
    // A repeated request key returns its existing immutable job, even after the source advances.
    const existing = await auth.supabase.from("creative_generation_runs").select("*").eq("actor_id", auth.user.id).eq("target_kind", kind.data).eq("target_id", p.targetId).eq("request_key", input.requestId).maybeSingle();
    if (existing.error) return unavailableGeneration();
    if (existing.data) {
      const run = existing.data as GenerationRun;
      if (generationHash(run.data.brief) !== generationHash(input.brief) || generationHash(run.data.reference ?? null) !== generationHash(reference ?? null) || generationHash(run.data.referenceImages ?? null) !== generationHash(referenceImages ?? null)) return NextResponse.json({ error: "This request key belongs to another brief." }, { status: 409 });
      return NextResponse.json({ run: generationView(run) }, { headers: privateHeaders });
    }
    const created = await admin.rpc("create_creative_generation", { p_actor: auth.user.id, p_kind: kind.data, p_target: p.targetId, p_key: input.requestId, p_data: data });
    if (created.error || !created.data?.id) return unavailableGeneration();
    scheduleGeneration(created.data.id);
    return NextResponse.json({ run: generationView(created.data as GenerationRun), ...(referenceWarnings.length ? { referenceWarnings } : {}) }, { status: 202, headers: privateHeaders });
  } catch { return NextResponse.json({ error: "Save your native document and its direction, then retry. Your work is kept." }, { status: 409, headers: privateHeaders }); }
}
