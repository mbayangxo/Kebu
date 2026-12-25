import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import {
  decideReviewItem,
  decideReviewItemInputSchema,
  setReviewItemArchived,
  setReviewItemFavorite,
  setReviewItemLockedLayers,
  lockedLayerIdsInputSchema,
  listReviewItemsForDesign,
} from "@/lib/studio/creative-review";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; itemId: string }> };

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("decide") }).extend(decideReviewItemInputSchema.shape),
  z.object({ action: z.literal("favorite"), isFavorite: z.boolean() }),
  z.object({ action: z.literal("archive"), archived: z.boolean() }),
  z.object({ action: z.literal("lock") }).extend(lockedLayerIdsInputSchema.shape),
]);

/**
 * One review item's decision/favorite/archive/locked-elements state. Every branch below calls
 * a lib/studio/creative-review.ts function that writes exactly one concern and nothing else —
 * in particular, the "decide" branch (which can reject a concept) never triggers regeneration;
 * see that module's own top-of-file doc comment for why that is structurally, not just
 * conventionally, true.
 */
export async function PATCH(req: Request, { params }: Params) {
  const originError = assertSameOriginMutation(req);
  if (originError) return originError;
  const limited = builderRateLimit(req);
  if (limited) return limited;

  const auth = await requireUser();
  if ("error" in auth) return auth.error;
  const { id: designId, itemId } = await params;

  // Defense in depth, same discipline as the UGC submissions review route's expectedCampaignId
  // check: the real authorization below (requireEditorForItem, inside each
  // lib/studio/creative-review.ts function) derives design access from the item's own stored
  // design_id regardless of this URL segment, but a mismatched URL is itself a sign of a wrong
  // link or stale client state, so it gets a clean 404 rather than silently acting on whichever
  // item itemId names.
  const owned = await listReviewItemsForDesign(auth.supabase, designId);
  if (!owned.ok || !owned.items.some((item) => item.id === itemId)) {
    return NextResponse.json({ error: "Review item not found for this design." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid review action.", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { supabase, user } = auth;

  switch (parsed.data.action) {
    case "decide": {
      const result = await decideReviewItem(supabase, user.id, itemId, { decision: parsed.data.decision, note: parsed.data.note });
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ item: result.item });
    }
    case "favorite": {
      const result = await setReviewItemFavorite(supabase, user.id, itemId, parsed.data.isFavorite);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ item: result.item });
    }
    case "archive": {
      const result = await setReviewItemArchived(supabase, user.id, itemId, parsed.data.archived);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ item: result.item });
    }
    case "lock": {
      const result = await setReviewItemLockedLayers(supabase, user.id, itemId, parsed.data.layerIds);
      if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
      return NextResponse.json({ item: result.item });
    }
  }
}
