/**
 * Supabase Storage Image Transforms
 * Converts storage object URLs to render/image URLs for WebP + resize.
 * Only transforms *.supabase.co URLs — all others pass through unchanged.
 */
export function supabaseImgUrl(src: string, width: number, quality = 80): string {
  if (!src?.trim()) return src;
  // Already a render URL — avoid double-transforming
  if (src.includes("/storage/v1/render/image/")) return src;
  // Match supabase object URL: https://<ref>.supabase.co/storage/v1/object/public/<rest>
  const m = src.match(/^(https?:\/\/[^/]+\.supabase\.co\/storage\/v1)\/object\/(public\/.+?)(\?.*)?$/);
  if (!m) return src;
  return `${m[1]}/render/image/${m[2]}?width=${width}&format=webp&quality=${quality}`;
}

/** Returns true only for Supabase-hosted assets (site-assets bucket, etc.) */
export function isSupabaseStorageUrl(src: string): boolean {
  return /supabase\.co\/storage\/v1\/object\/public\//.test(src);
}

/**
 * next.config.ts's `images.imageSizes` + `images.deviceSizes` (defaults —
 * keep in sync with next.config.ts). The optimizer 400s on any other `w`.
 */
const NEXT_IMAGE_ALLOWED_WIDTHS = [32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840];
/** next.config.ts's `images.qualities` default — the optimizer coerces anything else. */
const NEXT_IMAGE_DEFAULT_QUALITY = 75;

/**
 * Real server-side resize/reformat for any src a real `<Image>`/`SiteImage`
 * element can't be used for — a CSS `background-image`, or a hand-rolled
 * `<img>` whose own pan/zoom/crop math can't adopt `fill` — via Next's own
 * `/_next/image` optimizer (Vercel's built-in optimizer in production, the
 * dev-server optimizer locally). Works for local `/public` paths and any
 * remote host already allowed in next.config.ts's `images.remotePatterns`.
 *
 * `targetWidth` is snapped up to the nearest size Next is actually configured
 * to serve (the real, bounded request), never the exact pixel value — the
 * optimizer rejects any other width with a 400.
 */
/**
 * Real-resizes every `url(...)` reference inside a raw CSS string (e.g. a
 * template's `theme.customCss`, injected as a literal `<style>` tag — there
 * is no `<img>`/`background-image` React prop to intercept) to a bounded
 * width via `nextImageUrl`. Leaves `url(#fragment)`, external hosts not
 * configured in `images.remotePatterns`, and anything already-optimized
 * untouched (the optimizer would 400 on an unconfigured remote host).
 */
export function rewriteCssImageUrls(css: string, targetWidth: number, quality = NEXT_IMAGE_DEFAULT_QUALITY): string {
  return css.replace(/url\((['"]?)([^'")]+)\1\)/g, (match, quote: string, raw: string) => {
    // Only same-origin local paths — an external host not already allowed in
    // next.config.ts's `images.remotePatterns` would 400 at the optimizer.
    if (!raw.startsWith("/") || raw.startsWith("//")) return match;
    return `url(${quote}${nextImageUrl(raw, targetWidth, quality)}${quote})`;
  });
}

export function nextImageUrl(src: string, targetWidth: number, quality = NEXT_IMAGE_DEFAULT_QUALITY): string {
  const trimmed = src?.trim();
  if (!trimmed) return src;
  if (trimmed.startsWith("/_next/image") || trimmed.startsWith("data:")) return src;
  const width = NEXT_IMAGE_ALLOWED_WIDTHS.find((w) => w >= targetWidth) ?? NEXT_IMAGE_ALLOWED_WIDTHS[NEXT_IMAGE_ALLOWED_WIDTHS.length - 1]!;
  return `/_next/image?url=${encodeURIComponent(trimmed)}&w=${width}&q=${quality}`;
}
