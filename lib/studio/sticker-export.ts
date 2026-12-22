import { renderStickerSvg } from "./sticker-kit";

/**
 * Rasterizes a validated sticker spec to a transparent PNG data URL — the "transparent
 * stickers" + "export" half of the Emoji & Sticker Studio mandate. Browser-only (needs
 * `document`/`Image`/`canvas`), same convention as
 * lib/studio/canvas-document.ts's exportCanvasToPngDataUrlAsync. The sticker's own SVG
 * has no background shape, so the canvas stays transparent outside the character.
 */
export async function stickerToPngDataUrl(input: unknown, size = 512): Promise<{ dataUrl: string } | { error: string }> {
  if (typeof document === "undefined") return { error: "Export needs a browser." };
  let svg: string;
  try {
    svg = renderStickerSvg(input);
  } catch {
    return { error: "This sticker's settings aren't valid." };
  }

  const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  const image = new Image();
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Could not render this sticker."));
  });
  image.src = svgUrl;
  try {
    await loaded;
  } catch {
    return { error: "Could not render this sticker." };
  }

  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { error: "Export isn't supported in this browser." };
  ctx.clearRect(0, 0, size, size);
  ctx.drawImage(image, 0, 0, size, size);
  return { dataUrl: canvas.toDataURL("image/png") };
}

/** Triggers a browser download of the given data URL — same tiny helper pattern as lib/studio/canvas-document.ts's downloadBlob. */
export function downloadStickerPng(dataUrl: string, filename = "sticker.png"): void {
  if (typeof document === "undefined") return;
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

/**
 * Converts a `data:image/png;base64,...` URL (stickerToPngDataUrl's output)
 * into a real `File`, so it can be uploaded through the existing
 * /api/studio/upload route — the one path this app already uses for Studio
 * canvas/video media, reused here for sticker exports rather than inventing
 * a separate upload mechanism. Browser-only (needs `atob`).
 */
export function pngDataUrlToFile(dataUrl: string, filename = "sticker.png"): { file: File } | { error: string } {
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
