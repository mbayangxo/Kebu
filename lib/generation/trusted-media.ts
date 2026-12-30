import "server-only";

/**
 * The one trusted-media-host allowlist for lib/generation/*: an explicitly
 * configured host list (CREATIVE_GENERATION_MEDIA_HOSTS) plus Kebu's own
 * Supabase Storage hosts. Saved document URLs, and reference-screenshot
 * URLs a customer attaches to a generation request, are both untrusted
 * input — this is the single place that decides what may actually be
 * fetched, so inspectCandidate's saved-media check (browser.ts) and
 * fetchReferenceImages' reference-screenshot check (reference-images.ts)
 * share one trust boundary instead of maintaining two copies of the same
 * security-relevant allowlist that could silently drift apart.
 */
export function trustedMediaUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const allowedHosts = new Set((process.env.CREATIVE_GENERATION_MEDIA_HOSTS ?? "").split(",").map(host => host.trim()).filter(Boolean));
    return allowedHosts.has(url.hostname) || /^[a-z0-9-]+\.supabase\.co$/.test(url.hostname) ? url : null;
  } catch { return null; }
}
