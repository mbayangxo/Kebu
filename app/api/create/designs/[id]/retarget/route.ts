import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { resolveStudioDesignAccess } from "@/lib/studio/design-access";
import { duplicateDesignTitle } from "@/lib/studio/create-presets";
import { getPage, mirrorPageToDocument, parseCanvasDocument, type StudioDesignType } from "@/lib/studio/canvas-document";
import { designTypeDisplayName, retargetPageToDesignType, retargetRequestSchema } from "@/lib/studio/platform-resize";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Social Media & Content Studio — "Resize for another platform" (roadmap §5): retarget an
 * existing design's artwork onto a different platform format, into a NEW owned design, so the
 * original is never overwritten. Mirrors the established duplicate-design route's shape.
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

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = retargetRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a valid platform format to resize for." }, { status: 400 });
  }

  const access = await resolveStudioDesignAccess(supabase, { designId: id, userId: user.id });
  if (!access) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  const { data: source, error } = await supabase
    .from("create_designs")
    .select("id, title, design_type, canvas, business_id")
    .eq("id", id)
    .maybeSingle();

  if (error || !source) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  const sourceDesignType = source.design_type as StudioDesignType;
  const document = parseCanvasDocument(source.canvas, sourceDesignType);
  const page = getPage(document, parsed.data.pageId);
  const retargetedPage = retargetPageToDesignType(page, parsed.data.targetDesignType);
  const retargetedDocument = mirrorPageToDocument(document, retargetedPage);

  const title = `${duplicateDesignTitle(String(source.title ?? "Untitled")).replace(/ copy$/, "")} — ${designTypeDisplayName(parsed.data.targetDesignType)}`.slice(0, 120);

  const { data: design, error: insertErr } = await supabase
    .from("create_designs")
    .insert({
      owner_id: user.id,
      business_id: access.role === "owner" ? source.business_id : null,
      design_type: parsed.data.targetDesignType,
      title,
      canvas: retargetedDocument,
    })
    .select("id, title, design_type, business_id, canvas, created_at, updated_at")
    .single();

  if (insertErr || !design) {
    return NextResponse.json({ error: sanitizeApiError(insertErr?.message, "Could not resize this design.") }, { status: 500 });
  }

  return NextResponse.json({ design });
}
