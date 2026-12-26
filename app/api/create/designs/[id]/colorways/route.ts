import { NextResponse } from "next/server";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { builderRateLimit } from "@/lib/api-guard";
import { requireUser } from "@/lib/create/auth";
import { resolveStudioDesignAccess } from "@/lib/studio/design-access";
import { getPage, parseCanvasDocument, type StudioDesignType } from "@/lib/studio/canvas-document";
import { appendColorwayPages, colorwayRequestSchema, generateColorwayPages } from "@/lib/studio/colorways";
import { sanitizeApiError } from "@/lib/sanitize-error";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Product & Fashion Studio (roadmap §7) — colorways: append one new page per color swatch to
 * this SAME design (unlike "resize for platform", a colorway is a variant of the same design,
 * not a separate owned design), each a real duplicate of the chosen page with the named layers
 * recolored. Mutates the design in place, so it requires edit access, not just read access.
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
  const parsed = colorwayRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Choose a page, at least one layer, and at least one color swatch." }, { status: 400 });
  }

  const access = await resolveStudioDesignAccess(supabase, { designId: id, userId: user.id });
  if (!access) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }
  if (!access.canEdit) {
    return NextResponse.json({ error: "View-only access. Ask the owner for edit permission." }, { status: 403 });
  }

  const { data: source, error } = await supabase
    .from("create_designs")
    .select("id, design_type, canvas")
    .eq("id", id)
    .maybeSingle();
  if (error || !source) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  const document = parseCanvasDocument(source.canvas, source.design_type as StudioDesignType);
  const page = getPage(document, parsed.data.pageId);
  const newPages = generateColorwayPages(page, parsed.data.layerIds, parsed.data.swatches);
  const { doc: updatedDocument, appended } = appendColorwayPages(document, newPages);

  const { data: design, error: updateErr } = await supabase
    .from("create_designs")
    .update({ canvas: updatedDocument })
    .eq("id", id)
    .select("id, title, design_type, canvas, updated_at")
    .single();

  if (updateErr || !design) {
    return NextResponse.json({ error: sanitizeApiError(updateErr?.message, "Could not save the colorway pages.") }, { status: 500 });
  }

  return NextResponse.json({ design, appended, requested: parsed.data.swatches.length });
}
