import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { assertAiGenerationAllowance } from "@/lib/billing/ai-metering";
import { yandeConfigured } from "@/lib/yande/gateway";
import { isAiEnabledForCaller } from "@/lib/yande/ai-independence";
import { BRAND_DNA_SELECT, rowToBrandDna } from "@/lib/studio/brand-dna";
import { CAMPAIGN_SELECT, rowToCampaign } from "@/lib/studio/campaign-project";
import { AD_FORMATS, AD_PLATFORM_KEYS, platformSpec, type AdPlatformKey } from "@/lib/studio/ad-format";
import {
  buildAdConceptCanvas,
  buildCarouselAdConcept,
  applyMotionTiming,
  enforceBrandKit,
  buildInteractiveAdDocument,
  attachSpaceReferenceToAdConcept,
  adConceptSpecFromTemplate,
  type AdConceptColors,
  type AdTemplatePayload,
} from "@/lib/studio/ad-concepts";
import { generateDistinctAdConcepts } from "@/lib/studio/ad-concepts-generate";
import { getOwnedCreativeAssetPayload } from "@/lib/studio/creative-assets-marketplace";
import { canvasDocumentSchema } from "@/lib/studio/canvas-document";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  format: z.enum(AD_FORMATS),
  platform: z.enum(AD_PLATFORM_KEYS as unknown as [AdPlatformKey, ...AdPlatformKey[]]),
  /** Extra platforms to batch-resize the SAME approved concepts into, in one call. */
  batchPlatforms: z.array(z.enum(AD_PLATFORM_KEYS as unknown as [AdPlatformKey, ...AdPlatformKey[]])).max(8).default([]),
  conceptCount: z.number().int().min(1).max(6).default(4),
  useAi: z.boolean().default(false),
  prompt: z.string().trim().min(4).max(800).optional(),
  productImageUrl: z.union([z.literal(""), z.string().trim().url().max(500)]).optional(),
  /** carousel only: slide copy, in order. */
  slides: z.array(z.object({ headline: z.string().trim().min(1).max(120), subheadline: z.string().trim().max(200).optional(), cta: z.string().trim().max(40).optional() })).max(10).optional(),
  /** interactive only: where the CTA click should go. */
  ctaUrl: z.string().trim().max(500).optional(),
  /** 3d only: an existing immersive-space document this creative references. */
  spaceDocumentId: z.string().trim().max(80).optional(),
  /** Marketplace Asset: an owned "ad_template" listing (lib/studio/ad-concepts.ts's
   * AdTemplatePayload) to start from instead of generating N distinct concepts — one real
   * concept built from its saved archetype + this business's own name/photo/colors. */
  adTemplateAssetId: z.string().trim().max(80).optional(),
});

/**
 * Advertising & Campaign Studio — generate genuinely distinct ad concepts for a campaign.
 * Additive sibling to /generate (the simple 3-asset Creative Director pack): this route is
 * format/platform-aware, produces structurally distinct archetypes rather than one resized
 * layout, supports carousel/motion/interactive/3d/ugc/print/outdoor, and can batch-resize an
 * approved concept across several platforms in the same call.
 */
export async function POST(req: Request, { params }: Params) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id } = await params;
  const workspace = await loadActiveWorkspaceScope(supabase, user.id);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid ad generation request.", issues: parsed.error.flatten() }, { status: 400 });
  }
  const input = parsed.data;

  if (input.format === "video") {
    return NextResponse.json(
      { error: "Video-format ads are Studio Video Studio projects, not a canvas this route generates — create or link one from Studio Video, then attach its id to this campaign's video_project_ids." },
      { status: 400 },
    );
  }
  if (input.format === "3d" && !input.spaceDocumentId) {
    return NextResponse.json(
      { error: "A 3D-format ad references an existing immersive-space document — pass spaceDocumentId for the scene to attach, or build one in the 3D/Studio immersive editor first." },
      { status: 400 },
    );
  }
  if (!platformSpec(input.platform).formats.includes(input.format)) {
    return NextResponse.json({ error: `Platform "${input.platform}" does not support the "${input.format}" ad format.` }, { status: 400 });
  }
  if (input.format === "carousel" && (!input.slides || input.slides.length < 2)) {
    return NextResponse.json({ error: "A carousel needs at least 2 slides." }, { status: 400 });
  }

  let campaignQuery = supabase.from("studio_campaign_projects").select(CAMPAIGN_SELECT).eq("id", id);
  campaignQuery = workspace.activeBusinessId ? campaignQuery.eq("business_id", workspace.activeBusinessId) : campaignQuery.is("business_id", null);
  const { data: row, error } = await campaignQuery.maybeSingle();
  if (error || !row) {
    return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
  }
  const campaign = rowToCampaign(row as Record<string, unknown>);
  if (input.productImageUrl) {
    const url = new URL(input.productImageUrl);
    const privateMedia = /^\/api\/studio\/campaigns\/([a-f0-9-]{36})\/ugc-submissions\/([a-f0-9-]{36})\/media$/i.exec(url.pathname);
    if (privateMedia) {
      const callerOrigin = new URL(req.headers.get("origin") ?? req.url).origin;
      if (url.origin !== callerOrigin || privateMedia[1] !== id) {
        return NextResponse.json({ error: "Choose a photo approved for this campaign." }, { status: 403 });
      }
      const { data: approved } = await supabase.from("studio_ugc_submissions").select("id")
        .match({ id: privateMedia[2], campaign_id: id, status: "approved", media_kind: "image" })
        .maybeSingle();
      if (!approved) return NextResponse.json({ error: "Choose a photo approved for this campaign." }, { status: 403 });
    }
  }


  let dna = null;
  if (campaign.brand_kit_id) {
    const { data: kitRow } = await supabase.from("business_brand_kits").select(BRAND_DNA_SELECT).eq("id", campaign.brand_kit_id).maybeSingle();
    if (kitRow) dna = rowToBrandDna(kitRow as Record<string, unknown>);
  } else if (campaign.business_id) {
    const { data: kitRow } = await supabase
      .from("business_brand_kits")
      .select(BRAND_DNA_SELECT)
      .eq("business_id", campaign.business_id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (kitRow) dna = rowToBrandDna(kitRow as Record<string, unknown>);
  }

  const colors: AdConceptColors = {
    background: dna?.background_color ?? campaign.mood.backgroundColor ?? "#0F0D33",
    accent: dna?.accent_color ?? campaign.mood.accentColor ?? "#E05A2B",
    text: dna?.text_color,
  };
  const businessName = dna?.name ?? campaign.title;
  const prompt = input.prompt ?? campaign.mood.direction ?? campaign.brief ?? campaign.title;

  const conceptGroupId = `cg_${id.slice(0, 8)}_${Date.now().toString(36)}`;
  let usedAi = false;
  let fallback = true;
  const builtCanvases: { title: string; canvas: ReturnType<typeof canvasDocumentSchema.parse> }[] = [];
  let interactivePreview: { kcdDocumentId: string; warnings: string[] } | null = null;

  if (input.adTemplateAssetId) {
    const owned = await getOwnedCreativeAssetPayload(supabase, user.id, input.adTemplateAssetId, "ad_template");
    if (!owned.ok) return NextResponse.json({ error: owned.error }, { status: owned.status });
    const template = owned.payload as AdTemplatePayload;
    if (template.format !== input.format) {
      return NextResponse.json({ error: `This template was made for the "${template.format}" format — switch the format to match, or pick a different template.` }, { status: 400 });
    }
    const spec = adConceptSpecFromTemplate(template, { businessName, productImageUrl: input.productImageUrl || undefined, colors });
    let canvas = buildAdConceptCanvas({ format: input.format, platform: input.platform, spec, conceptGroupId });
    if (input.format === "motion") canvas = applyMotionTiming(canvas);
    builtCanvases.push({ title: `${businessName} — ${owned.name}`, canvas });
    fallback = false;
  } else if (input.format === "carousel") {
    const canvas = buildCarouselAdConcept({
      platform: input.platform,
      colors,
      productImageUrl: input.productImageUrl || undefined,
      slides: input.slides!.map((s) => ({ business: businessName, headline: s.headline, subheadline: s.subheadline, cta: s.cta })),
      conceptGroupId,
    });
    builtCanvases.push({ title: `${businessName} — carousel`, canvas });
  } else {
    const useAi = input.useAi && yandeConfigured() && (await isAiEnabledForCaller({
      supabase, userId: user.id, requireConfirmedPreference: true,
    })).enabled;
    if (useAi) {
      const meter = await assertAiGenerationAllowance(supabase, user.id, { action: "studio_generate" });
      if (!meter.ok) {
        return NextResponse.json({ error: meter.error, upgradeHint: meter.upgradeHint }, { status: meter.status });
      }
    }
    const result = await generateDistinctAdConcepts({
      prompt,
      businessName,
      format: input.format,
      platform: input.platform,
      colors,
      conceptCount: input.conceptCount,
      productImageUrl: input.productImageUrl || undefined,
      userId: user.id,
      useAi,
      seed: `${id}:${prompt}`,
    });
    usedAi = result.usedAi;
    fallback = result.fallback;
    for (const concept of result.concepts) {
      let canvas = concept.canvas;
      if (input.format === "motion") canvas = applyMotionTiming(canvas);
      if (input.format === "3d" && input.spaceDocumentId) canvas = attachSpaceReferenceToAdConcept(canvas, input.spaceDocumentId);
      builtCanvases.push({ title: concept.title, canvas });

      // Batch per-platform resizing of the first concept, within the same call — reuses the
      // exact spec that produced it, correctly reflowed per target platform.
      if (input.batchPlatforms.length) {
        const { batchResizeAdConcept } = await import("@/lib/studio/ad-concepts");
        for (const resized of batchResizeAdConcept(concept.spec, input.format, input.batchPlatforms, conceptGroupId)) {
          builtCanvases.push({ title: `${concept.title} (${platformSpec(resized.platform).label})`, canvas: resized.canvas });
        }
      }
    }
    if (input.format === "interactive" && input.ctaUrl && builtCanvases[0]) {
      const { document, warnings } = buildInteractiveAdDocument(builtCanvases[0].canvas, { url: input.ctaUrl, title: builtCanvases[0].title });
      interactivePreview = { kcdDocumentId: document.id, warnings };
    }
  }

  const designsOut: { id: string; title: string; design_type: string }[] = [];
  const createdIds: string[] = [];
  const archetypesUsed = new Set<string>();
  const createdConceptGroups: { designId: string; conceptGroupId: string }[] = [];
  const createdDesignGroups: { designId: string; groupId: string | null }[] = [];
  for (const built of builtCanvases) {
    const finalCanvas = dna ? enforceBrandKit(built.canvas, dna) : built.canvas;
    if (finalCanvas.adCreative?.archetype) archetypesUsed.add(finalCanvas.adCreative.archetype);
    const creativePlatform = finalCanvas.adCreative?.platform as AdPlatformKey | undefined;
    const { data: design, error: insErr } = await supabase
      .from("create_designs")
      .insert({
        owner_id: user.id,
        business_id: campaign.business_id,
        title: built.title.slice(0, 120),
        design_type: creativePlatform ? platformSpec(creativePlatform).designType : "poster",
        canvas: finalCanvas,
      })
      .select("id, title, design_type")
      .single();
    if (insErr || !design) continue;
    createdIds.push(design.id);
    designsOut.push(design);
    createdDesignGroups.push({ designId: design.id, groupId: finalCanvas.adCreative?.conceptGroupId ?? null });
    if (finalCanvas.adCreative?.conceptGroupId) {
      createdConceptGroups.push({ designId: design.id, conceptGroupId: finalCanvas.adCreative.conceptGroupId });
    }
  }

  if (!createdIds.length) {
    return NextResponse.json({ error: "Could not create any ad creatives for this campaign." }, { status: 500 });
  }

  // Seed a real, pending Creative Review Room item for every created design (roadmap §12) —
  // generated content lands in the one shared review workspace, not only in the campaign's own
  // design list. Siblings generated in this same call share their design's own real
  // conceptGroupId (the same id variant-metrics grouping above just used), so a reviewer can
  // compare them side-by-side via listReviewItemsForGroup. Best-effort: a failure here never
  // blocks the generate call itself from returning the real designs it already created.
  if (createdDesignGroups.length) {
    const { createReviewItem } = await import("@/lib/studio/creative-review");
    for (const g of createdDesignGroups) {
      await createReviewItem(supabase, user.id, { designId: g.designId, groupId: g.groupId }).catch(() => undefined);
    }
  }

  const designIds = [...new Set([...campaign.design_ids, ...createdIds])].slice(0, 40);
  const { data: updated, error: upErr } = await supabase
    .from("studio_campaign_projects")
    .update({
      design_ids: designIds,
      meta: { ...campaign.meta, lastAdGenerationAt: new Date().toISOString(), usedAi, fallback, lastAdFormat: input.format },
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .select(CAMPAIGN_SELECT)
    .single();

  if (upErr || !updated) {
    return NextResponse.json({ error: "Ad creatives were made but the campaign link failed.", designs: designsOut }, { status: 500 });
  }

  // Seed a real, all-zero "no data yet" variant-metrics row for every sibling in a genuine
  // multi-concept batch, so Advertising & Campaign Studio's comparison view has something to
  // show and edit right away — best-effort, never blocks the generate call itself on failure
  // (same discipline as the marketplace's own best-effort acquire-time copy).
  const linkedConceptGroups = createdConceptGroups.filter((g) => designIds.includes(g.designId));
  const groupCounts = new Map<string, number>();
  for (const g of linkedConceptGroups) groupCounts.set(g.conceptGroupId, (groupCounts.get(g.conceptGroupId) ?? 0) + 1);
  const multiConceptGroups = linkedConceptGroups.filter((g) => (groupCounts.get(g.conceptGroupId) ?? 0) > 1);
  if (multiConceptGroups.length) {
    const { upsertVariantMetrics, variantMetricsInputSchema } = await import("@/lib/studio/ad-variant-metrics");
    const zeroMetrics = variantMetricsInputSchema.parse({});
    for (const g of multiConceptGroups) {
      await upsertVariantMetrics(supabase, {
        userId: user.id,
        businessId: campaign.business_id,
        campaignId: campaign.id,
        designId: g.designId,
        conceptGroupId: g.conceptGroupId,
        input: zeroMetrics,
      }).catch(() => undefined);
    }
  }

  return NextResponse.json({
    campaign: rowToCampaign(updated as Record<string, unknown>),
    designs: designsOut,
    usedAi,
    fallback,
    archetypes: [...archetypesUsed],
    interactivePreview,
    message: usedAi
      ? `${designsOut.length} genuinely distinct ${input.format} concept(s) generated.`
      : `${designsOut.length} ${input.format} concept(s) created with Studio layouts and Brand DNA.`,
  });
}
