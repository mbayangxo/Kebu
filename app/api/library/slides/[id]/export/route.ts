import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { blankSlide, newSlideId, slideSchema } from "@/lib/slides/schema";
import { buildSlidesPdf } from "@/lib/slides/export-pdf";
import { buildSlidesPptx } from "@/lib/slides/export-pptx";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Real export, RLS-gated the same way as GET on the content route: no body
 * row read bypasses the user-scoped client. `?format=pdf` (default) or
 * `?format=pptx`.
 */
export async function GET(req: Request, { params }: Params) {
  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase } = auth;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid deck id." }, { status: 400 });
  }
  const query = new URL(req.url).searchParams;
  const format = query.get("format") === "pptx" ? "pptx" : "pdf";
  const revision = query.get("revision");

  const { data: node, error: nodeError } = await supabase
    .from("library_nodes")
    .select("id, title, kind")
    .eq("id", id)
    .eq("kind", "slide")
    .maybeSingle();
  if (nodeError || !node) {
    return NextResponse.json({ error: "Deck not found." }, { status: 404 });
  }

  const { data: body, error: bodyError } = await supabase
    .from("slide_bodies")
    .select("slides, width, height, updated_at")
    .eq("id", id)
    .maybeSingle();

  if (bodyError) return NextResponse.json({ error: "Could not load saved slides for export." }, { status: 503 });
  if (revision !== null && revision !== (body?.updated_at ?? "initial")) {
    return NextResponse.json({ error: "This deck changed. Reopen it before exporting." }, { status: 409 });
  }
  const savedSlides = body?.slides ?? [];
  const emptyDeck = Array.isArray(savedSlides) && savedSlides.length === 0;
  const parsed = z.array(slideSchema).min(1).safeParse(emptyDeck ? [blankSlide(newSlideId())] : savedSlides);
  if (!parsed.success) return NextResponse.json({ error: "Saved slides could not be exported." }, { status: 422 });
  const slides = parsed.data;
  const width = body?.width ?? 1920;
  const height = body?.height ?? 1080;

  const filename = (node.title || "deck").replace(/[^a-z0-9-_ ]/gi, "").trim().slice(0, 80) || "deck";

  try {
    if (format === "pptx") {
      const bytes = await buildSlidesPptx(slides, width, height);
      return new NextResponse(Buffer.from(bytes), {
        status: 200,
        headers: {
          "Cache-Control": "private, no-store",
          "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
          "Content-Disposition": `attachment; filename="${filename}.pptx"`,
        },
      });
    }
    const bytes = await buildSlidesPdf(slides, width, height);
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Cache-Control": "private, no-store",
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}.pdf"`,
      },
    });
  } catch {
    return NextResponse.json({ error: "Could not export deck." }, { status: 500 });
  }
}
