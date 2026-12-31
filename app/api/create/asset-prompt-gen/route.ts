import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOriginMutation } from "@/lib/admin/assert-admin-cookie";
import { requireUser } from "@/lib/create/auth";
import { builderRateLimit } from "@/lib/api-guard";
import { sanitizeApiError } from "@/lib/sanitize-error";
import { assetPromptBriefSchema, generateAssetPrompts } from "@/lib/create/asset-prompt-gen";
import { fetchTrustedReferenceImages, MAX_STYLE_REFERENCES } from "@/lib/create/reference-images";

export const dynamic = "force-dynamic";

const bodySchema = z.object({
  brief: assetPromptBriefSchema,
  /** Already-uploaded Kebu storage URLs (e.g. the customer's own photo) — never arbitrary URLs. */
  referenceImageUrls: z.array(z.string()).max(MAX_STYLE_REFERENCES).optional(),
});

/**
 * Creative Asset Generation — writes a precise prompt for an EXTERNAL image generator
 * (no live image-generation provider exists in Kebu today, confirmed by direct search; see
 * lib/create/asset-prompt-gen.ts's file comment for the full reasoning). This is a real,
 * actionable piece of that directive that doesn't require one: producing the prompt text is a
 * text-generation task, served by the already-live Yande gateway.
 */
export async function POST(req: Request) {
  const csrf = assertSameOriginMutation(req);
  if (csrf) return csrf;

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
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid input.", issues: parsed.error.flatten() }, { status: 400 });
  }
  const { brief, referenceImageUrls } = parsed.data;

  if (brief.representsRealPerson && !(referenceImageUrls?.length)) {
    return NextResponse.json({ error: "Upload a reference photo of the real person first." }, { status: 400 });
  }

  let referenceImages: Awaited<ReturnType<typeof fetchTrustedReferenceImages>>["images"] = [];
  let referenceWarnings: string[] = [];
  if (referenceImageUrls?.length) {
    const fetched = await fetchTrustedReferenceImages(referenceImageUrls);
    referenceImages = fetched.images;
    referenceWarnings = fetched.warnings;
  }

  const result = await generateAssetPrompts({ brief, userId: auth.user.id, referenceImages });
  if (!result.ok) {
    return NextResponse.json({ error: sanitizeApiError(result.error) }, { status: 502 });
  }
  return NextResponse.json({
    ...result.result,
    referenceWarnings: referenceWarnings.length ? referenceWarnings : undefined,
  });
}
