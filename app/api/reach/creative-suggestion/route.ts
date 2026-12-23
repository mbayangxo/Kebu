import { NextResponse } from "next/server";
import { z } from "zod";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { assertProjectEditorAccess, dbForProjectAccess } from "@/lib/create/project-access";
import { isAllowedDestinationUrl } from "@/lib/reach/campaigns";
import { buildReachCreativeSystemPrompt, reachCreativeSuggestionSchema } from "@/lib/yande/reach-creative";
import { yandeConfigured, yandeStructured } from "@/lib/yande/gateway";

export const dynamic = "force-dynamic";

const payload = z.object({
  title: z.string().trim().min(1).max(120),
  destinationUrl: z.string().trim().min(1).max(500).optional(),
  /** When set, a shop this creator can edit — grounds the suggestion in its real products. */
  projectId: z.string().uuid().optional().nullable(),
});

/**
 * Yande Marketing's first real slice: suggest a Reach campaign headline +
 * creative note, grounded only in the real design/page title and (when a
 * shop destination is given) that shop's real, currently-active products.
 * Used from both Studio's quick-promote form and the main Reach dashboard's
 * headline editor — a suggestion to edit or discard, never auto-applied.
 */
export async function POST(req: Request) {
  const limited = builderRateLimit(req);
  if (limited) return limited;
  if (!yandeConfigured()) {
    return NextResponse.json({ error: "Yande is not connected to an AI provider in this environment." }, { status: 503 });
  }

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { supabase, user } = auth;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }
  const parsed = payload.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }

  if (parsed.data.destinationUrl && !isAllowedDestinationUrl(parsed.data.destinationUrl)) {
    return NextResponse.json({ error: "That destination isn't a valid link." }, { status: 400 });
  }

  let shopTitle: string | null = null;
  let products: { name: string; priceLabel: string }[] = [];

  if (parsed.data.projectId) {
    const access = await assertProjectEditorAccess(supabase, {
      userId: user.id,
      email: user.email,
      projectId: parsed.data.projectId,
      select: "id, title, business_id",
      action: "reach-creative-suggestion",
      minimumRole: "viewer",
    });
    if (!access) {
      return NextResponse.json({ error: "Project not found." }, { status: 404 });
    }
    shopTitle = access.project.title ?? null;
    const db = dbForProjectAccess(supabase, access.via);
    const { data: productRows } = await db
      .from("project_products")
      .select("name, price_label")
      .eq("project_id", parsed.data.projectId)
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .limit(6);
    products = (productRows ?? []).map((p) => ({ name: p.name as string, priceLabel: (p.price_label as string) ?? "" }));
  }

  const systemPrompt = buildReachCreativeSystemPrompt({ title: parsed.data.title, shopTitle, products });

  try {
    const { output } = await yandeStructured({
      feature: "reach_creative_suggestion",
      userId: user.id,
      systemPrompt,
      schema: reachCreativeSuggestionSchema,
      data: { title: parsed.data.title, shopTitle, products },
      maxTokens: 400,
    });
    return NextResponse.json({ suggestion: output });
  } catch {
    // Never echo the underlying provider error — yandeStructured's own
    // failure text is not ours to sanitize-and-forward (unlike a DB error),
    // the same discipline every other Yande route in this codebase follows.
    return NextResponse.json({ error: "Yande couldn't suggest creative right now. Try again in a moment." }, { status: 502 });
  }
}
