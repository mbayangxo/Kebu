import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { loadActiveWorkspaceScope } from "@/lib/account/server-workspace";
import { resolveStudioDesignAccess } from "@/lib/studio/design-access";
import { BRAND_KIT_SELECT, type BrandKitRow } from "@/lib/studio/brand-kit";
import { getPage, parseCanvasDocument, type StudioDesignType } from "@/lib/studio/canvas-document";
import { checkPageBrandCompliance } from "@/lib/studio/brand-compliance";

export const dynamic = "force-dynamic";

const checkSchema = z.object({
  designId: z.uuid(),
  brandKitId: z.uuid(),
  pageId: z.string().trim().min(1).max(60).optional(),
});

/**
 * Creative Director / Business Creative Hub — "Brand Kit enforcement" (roadmap §3/§4): check one
 * real design's real layers against one real Brand Kit's real approved colors/fonts/assets.
 * Read-only; never mutates the design.
 */
export async function POST(req: Request) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = checkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a design and a brand kit to check." }, { status: 400 });
  }

  const access = await resolveStudioDesignAccess(supabase, { designId: parsed.data.designId, userId: user.id });
  if (!access) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  const { data: designRow, error: designErr } = await supabase
    .from("create_designs")
    .select("id, design_type, canvas")
    .eq("id", parsed.data.designId)
    .maybeSingle();
  if (designErr || !designRow) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  const workspace = await loadActiveWorkspaceScope(supabase, user.id);
  let kitQuery = supabase.from("business_brand_kits").select(BRAND_KIT_SELECT).eq("id", parsed.data.brandKitId);
  kitQuery = workspace.activeBusinessId
    ? kitQuery.eq("business_id", workspace.activeBusinessId)
    : kitQuery.is("business_id", null).eq("owner_id", user.id);
  const { data: kit } = await kitQuery.maybeSingle<BrandKitRow>();
  if (!kit) {
    return NextResponse.json({ error: "Brand kit not found in this workspace." }, { status: 404 });
  }

  const document = parseCanvasDocument(designRow.canvas, designRow.design_type as StudioDesignType);
  const page = getPage(document, parsed.data.pageId);
  const report = checkPageBrandCompliance(page, kit);

  return NextResponse.json({ report });
}
