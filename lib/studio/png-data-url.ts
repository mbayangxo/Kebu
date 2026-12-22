/**
 * Converts a `data:image/png;base64,...` URL — whatever rasterized it
 * (stickerToPngDataUrl, exportCanvasToPngDataUrlAsync, …) — into a real
 * `File`, so it can be uploaded through the existing /api/studio/upload
 * route instead of each export path inventing its own upload mechanism.
 * Browser-only (needs `atob`). Originally built for sticker exports
 * (lib/studio/sticker-export.ts re-exports it for that call site); has no
 * sticker-specific logic at all, so it lives here as a shared utility.
 */
export function pngDataUrlToFile(dataUrl: string, filename = "image.png"): { file: File } | { error: string } {
  const match = /^data:image\/png;base64,(.+)$/.exec(dataUrl);
  if (!match) return { error: "Not a PNG data URL." };
  if (typeof atob === "undefined") return { error: "Export needs a browser." };
  let binary: string;
  try {
    binary = atob(match[1]!);
  } catch {
    return { error: "This export could not be decoded." };
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { file: new File([bytes], filename, { type: "image/png" }) };
}
