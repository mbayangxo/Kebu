import "server-only";
import { trustedMediaUrl } from "./trusted-media";
import type { ReviewImage } from "./provider";

// Mirrors lib/generation/provider.ts's own caps exactly (validateSerializedInput):
// a request is rejected once it carries more than 4 images, or any image over
// 1.5MB. Capping here too means a customer who attaches too much gets a
// specific, actionable warning instead of a generic "choose a smaller scope"
// failure from deep inside the provider call.
const MAX_REFERENCE_IMAGES = 4;
const MAX_REFERENCE_IMAGE_BYTES = 1_500_000;

export type ReferenceImageFetchResult = { images: ReviewImage[]; warnings: string[] };

/**
 * Fetches a customer's own uploaded reference screenshots/photos (e.g. from
 * the existing /api/create/draft-photos upload, which already stores to the
 * site-assets bucket and returns a trusted Supabase Storage URL) so a
 * generation run's provider call can see — and genuinely analyze and
 * reconstruct — a real visual reference, per
 * docs/product/KEBU-UNIVERSAL-BUILDER-AND-SCREENSHOT-TO-WEBSITE.md §3.
 *
 * This is deliberately narrower than a sibling branch's own
 * lib/create/reference-images.ts (not present on this branch): that
 * helper's job is handing an owner's uploaded image to Yande for
 * mood/style guidance only. This one feeds the generation provider's
 * vision input specifically so a candidate can be built FROM a reference's
 * real structure — never fetching an arbitrary external site's own
 * rendering, which is a materially different, unbuilt capability (see the
 * spec's own §7 audit note on "website URL" references).
 *
 * Every per-URL failure becomes a warning, never a thrown error: a
 * customer should always be able to proceed with however many references
 * were actually usable, and see exactly what was dropped and why.
 */
export async function fetchReferenceImages(urls: string[]): Promise<ReferenceImageFetchResult> {
  const images: ReviewImage[] = [];
  const warnings: string[] = [];
  const selected = urls.slice(0, MAX_REFERENCE_IMAGES);
  for (const raw of selected) {
    const url = trustedMediaUrl(raw);
    if (!url) { warnings.push(`${raw}: not a trusted media host.`); continue; }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!response.ok) { warnings.push(`${raw}: could not be downloaded.`); continue; }
      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      const mediaType: ReviewImage["mediaType"] | null = contentType.startsWith("image/png") ? "image/png"
        : contentType.startsWith("image/jpeg") || contentType.startsWith("image/jpg") ? "image/jpeg" : null;
      if (!mediaType) { warnings.push(`${raw}: must be a JPEG or PNG image.`); continue; }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.byteLength === 0) { warnings.push(`${raw}: is empty.`); continue; }
      if (buffer.byteLength > MAX_REFERENCE_IMAGE_BYTES) { warnings.push(`${raw}: is larger than ${Math.floor(MAX_REFERENCE_IMAGE_BYTES / 1_000_000)}MB.`); continue; }
      images.push({ data: buffer.toString("base64"), mediaType });
    } catch { warnings.push(`${raw}: could not be used.`); }
  }
  if (urls.length > MAX_REFERENCE_IMAGES) warnings.push(`Only the first ${MAX_REFERENCE_IMAGES} reference images were used.`);
  return { images, warnings };
}
