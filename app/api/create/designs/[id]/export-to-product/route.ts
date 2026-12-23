import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { parseCanvasDocument, exportCanvasToPngDataUrl } from "@/lib/studio/canvas-document";
import type { StudioDesignType } from "@/lib/studio/canvas-document";
import { recalculateReadinessForProject } from "@/lib/kebu-id/recalculate-hooks";
import { resolveStudioDesignAccess } from "@/lib/studio/design-access";
import { assertShopProjectAccess } from "@/lib/shop/shop-project-access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const exportSchema = z.object({
  projectId: z.string().uuid(),
  productId: z.string().uuid().optional(),
  productName: z.string().trim().min(1).max(120).optional(),
  /** Client-rendered PNG data URL when server cannot render canvas */
  imageDataUrl: z.string().max(2_000_000).optional(),
});

/** Export a Studio design image onto a Shop product (new or existing). */
export async function POST(req: Request, { params }: Params) {
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;
  const { id: designId } = await params;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = exportSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  // Design access follows the same owner-or-active-editor-collaborator model
  // every other Studio design route uses (lib/studio/design-access.ts), not
  // a raw owner_id filter — a design shared with an editor collaborator (a
  // real, already-supported case: studio_design_collaborators +
  // create_designs' own RLS already allow this read) was previously always
  // rejected here as "not found", even though the same user could open and
  // edit the design in Studio itself.
  const designAccess = await resolveStudioDesignAccess(supabase, { designId, userId: user.id });
  if (!designAccess?.canEdit) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  const { data: design } = await supabase
    .from("create_designs")
    .select("id, title, design_type, canvas")
    .eq("id", designId)
    .maybeSingle();

  if (!design) {
    return NextResponse.json({ error: "Design not found." }, { status: 404 });
  }

  // Project access follows the same owner-or-business-team model every
  // other Shop product route uses (assertShopProjectAccess) — previously a
  // raw owner_id filter, which incorrectly blocked a non-owner business
  // team member with real Shop edit rights from sending a Studio design to
  // their own shared shop.
  const projectAccess = await assertShopProjectAccess(supabase, {
    userId: user.id,
    email: user.email,
    projectId: parsed.data.projectId,
    select: "id, business_id",
    action: "export-to-product",
  });

  if (!projectAccess) {
    return NextResponse.json({ error: "Project not found." }, { status: 404 });
  }
  const { project, db } = projectAccess;

  const doc = parseCanvasDocument(design.canvas, design.design_type as StudioDesignType);
  let imageUrl = parsed.data.imageDataUrl?.trim() ?? "";

  if (!imageUrl.startsWith("data:image/")) {
    const serverRender = exportCanvasToPngDataUrl(doc);
    if (serverRender) imageUrl = serverRender;
  }

  if (!imageUrl.startsWith("data:image/") && !imageUrl.startsWith("http") && !imageUrl.startsWith("/")) {
    return NextResponse.json(
      {
        error:
          "Could not export image. Open the design in Studio and use Send to Shop — your browser renders the PNG.",
      },
      { status: 400 },
    );
  }

  let productId = parsed.data.productId;
  let productName = parsed.data.productName ?? design.title;

  if (productId) {
    const { data: existing } = await db
      .from("project_products")
      .select("id")
      .eq("id", productId)
      .eq("project_id", parsed.data.projectId)
      .maybeSingle();
    if (!existing) {
      return NextResponse.json({ error: "Product not found in this shop." }, { status: 404 });
    }

    const { error: updErr } = await db
      .from("project_products")
      .update({
        image_url: imageUrl,
        create_design_id: designId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", productId);

    if (updErr) {
      return NextResponse.json({ error: "Could not update product image." }, { status: 500 });
    }
  } else {
    const { data: last } = await db
      .from("project_products")
      .select("sort_order")
      .eq("project_id", parsed.data.projectId)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data: created, error: createErr } = await db
      .from("project_products")
      .insert({
        project_id: parsed.data.projectId,
        business_id: project.business_id,
        name: productName,
        description: `From Studio design: ${design.title}`,
        price_label: "",
        image_url: imageUrl,
        create_design_id: designId,
        sort_order: (last?.sort_order ?? 0) + 1,
        is_active: true,
      })
      .select("id, name")
      .single();

    if (createErr || !created) {
      return NextResponse.json({ error: "Could not create product from design." }, { status: 500 });
    }
    productId = created.id;
    productName = created.name;
  }

  await recalculateReadinessForProject(supabase, parsed.data.projectId);
  const { syncCatalogToProductsSections } = await import("@/lib/create/sync-catalog-to-sections");
  await syncCatalogToProductsSections(db, parsed.data.projectId);

  return NextResponse.json({
    ok: true,
    productId,
    productName,
    imageUrl,
    shopPath: `/shop/${parsed.data.projectId}?tab=products`,
  });
}
