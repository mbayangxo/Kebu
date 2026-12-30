import "server-only";
import type { YandeChatImage } from "@/lib/yande/gateway";

/**
 * Fetches owner-uploaded style/design-reference images (screenshots, mood
 * images) for Build-It-For-Me, server-side, so they can be sent to Yande as
 * real multimodal input (lib/yande/gateway.ts's `images`).
 *
 * This is NOT general URL fetching. Per the Reference Intelligence/Site
 * Director architecture note (docs/decisions/3I-generative-experience-blueprint.md
 * §"no automatic fetching of arbitrary URLs"), only Kebu's own trusted
 * storage hosts are fetched, mirroring the exact allowlist shape
 * lib/generation/browser.ts already uses for the same reason: a saved
 * design/photo upload URL is trusted; an arbitrary owner-pasted web address
 * is not and is never fetched here. A relative path (no hostname to check)
 * is skipped with a warning rather than guessed at.
 */

export const MAX_STYLE_REFERENCES = 3;
const MAX_REFERENCE_BYTES = 1_500_000;
const FETCH_TIMEOUT_MS = 10_000;
const ALLOWED_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

function trustedHostnames(): Set<string> {
  const hosts = new Set<string>();
  for (const value of [process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_URL]) {
    if (!value) continue;
    try {
      hosts.add(new URL(value).hostname.toLowerCase());
    } catch {
      /* Not a usable URL; ignore. */
    }
  }
  return hosts;
}

function isTrustedReferenceUrl(value: string, trusted: Set<string>): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const hostname = url.hostname.toLowerCase();
  return trusted.has(hostname) || /^[a-z0-9-]+\.supabase\.co$/.test(hostname);
}

async function fetchBoundedImage(url: string, signal: AbortSignal): Promise<{ bytes: Uint8Array; mediaType: string } | null> {
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok || !response.body) return null;
  const mediaType = (response.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) return null;
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_REFERENCE_BYTES) return null;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_REFERENCE_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes: out, mediaType };
}

export type ReferenceImageResult = { images: YandeChatImage[]; warnings: string[] };

/** Fetches up to MAX_STYLE_REFERENCES trusted reference images; never throws — unusable references become warnings. */
export async function fetchTrustedReferenceImages(urls: string[]): Promise<ReferenceImageResult> {
  const images: YandeChatImage[] = [];
  const warnings: string[] = [];
  const trusted = trustedHostnames();

  for (const url of urls.slice(0, MAX_STYLE_REFERENCES)) {
    if (!isTrustedReferenceUrl(url, trusted)) {
      warnings.push(`A design reference was skipped — it is not a trusted Kebu upload.`);
      continue;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
      const fetched = await fetchBoundedImage(url, controller.signal).finally(() => clearTimeout(timer));
      if (!fetched) {
        warnings.push(`A design reference could not be used (unavailable, too large, or not a supported image type).`);
        continue;
      }
      images.push({
        data: Buffer.from(fetched.bytes).toString("base64"),
        mediaType: fetched.mediaType as YandeChatImage["mediaType"],
      });
    } catch {
      warnings.push(`A design reference could not be loaded in time.`);
    }
  }

  return { images, warnings };
}
