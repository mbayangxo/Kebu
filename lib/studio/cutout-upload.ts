import type { CutoutUpload } from "@/app/components/create/cutout-studio";

/**
 * Turns one `/api/studio/upload` fetch Response (already parsed as JSON, or the
 * parse failure itself) into Cutout Studio's upload contract. Split out from the
 * component so the response-shape logic -- the only part of the wiring that isn't
 * already covered by cutout-mask.ts's own 14 unit tests -- is directly testable
 * without a DOM.
 */
export function studioUploadResultFromResponse(
  ok: boolean,
  data: unknown,
): { ok: true; url: string } | { ok: false; error: string } {
  const record = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  if (!ok) {
    return { ok: false, error: typeof record.error === "string" ? record.error : "Upload failed." };
  }
  if (typeof record.url !== "string" || !record.url) {
    return { ok: false, error: "Upload succeeded but returned no file location." };
  }
  return { ok: true, url: record.url };
}

/** Builds a Cutout Studio upload function bound to one design, via Studio's own upload route. */
export function buildStudioCutoutUpload(designId: string): CutoutUpload {
  return async (file) => {
    try {
      const body = new FormData();
      body.append("file", file);
      body.append("designId", designId);
      const res = await fetch("/api/studio/upload", { method: "POST", credentials: "include", body });
      const data = await res.json().catch(() => ({}));
      return studioUploadResultFromResponse(res.ok, data);
    } catch {
      return { ok: false, error: "Network error during upload." };
    }
  };
}
