/**
 * Advertising & Campaign Studio — real print bleed/trim export for the print ad formats
 * (roadmap §4's honestly-disclosed remaining scope, item 3).
 *
 * Scoped honestly: this adds a real bleed margin and real PDF TrimBox/BleedBox/MediaBox
 * metadata — the actual thing a commercial printer's software looks for — for `print_flyer`
 * and `print_poster`, whose trim sizes (816x1056 = exactly US Letter at this codebase's own
 * 96dpi nominal pixel basis; 900x1200 at the same basis) make a single, well-established
 * commercial-print bleed default (0.125in / 1/8in, used across most US print shops) a safe,
 * disclosed assumption. `billboard` (outdoor) deliberately does NOT get a fabricated bleed
 * value here: real large-format/outdoor bleed is vendor- and material-specific (roll-fed
 * vinyl, rigid substrate, …) in a way this codebase has no way to know — per the roadmap's own
 * "document requirements, don't fake output fidelity" rule for exactly this class of
 * production-specific workflow (§11). `printBleedSpec()` only accepts the two print kinds at
 * the type level for this reason; outdoor stays on the ordinary flat export + its existing
 * safe-zone guide (lib/studio/ad-format.ts) until/unless a real vendor spec is supplied.
 *
 * Stays at this codebase's existing 96dpi nominal screen-pixel resolution rather than claiming
 * a press-calibrated 300dpi output it cannot actually produce (the canvas-2D rasterizer does
 * not upscale source images) — disclosed, not silently assumed.
 */
import {
  AD_PLATFORM_SPECS,
  platformSpec,
} from "@/lib/studio/ad-format";
import { artboardSize, exportCanvasToPngDataUrlAsync, type CanvasDocument, type CanvasLayer, canvasDocumentSchema } from "@/lib/studio/canvas-document";
import { pngDataUrlToJpegDataUrl } from "@/lib/studio/export-pack";

export const PRINT_BLEED_INCHES = 0.125;
export const PRINT_NOMINAL_DPI = 96;

/** The only two ad platforms this module adds real bleed/trim export for — see module doc
 * for why outdoor (billboard) is deliberately excluded rather than guessed. */
export const PRINT_BLEED_PLATFORMS = ["print_flyer", "print_poster"] as const;
export type PrintBleedPlatform = (typeof PRINT_BLEED_PLATFORMS)[number];
export function isPrintBleedPlatform(platform: string): platform is PrintBleedPlatform {
  return (PRINT_BLEED_PLATFORMS as readonly string[]).includes(platform);
}

export type PrintBleedSpec = {
  platform: PrintBleedPlatform;
  bleedInches: number;
  dpi: number;
  bleedPx: number;
  trimWidthPx: number;
  trimHeightPx: number;
  bleedWidthPx: number;
  bleedHeightPx: number;
};

export function printBleedSpec(platform: PrintBleedPlatform): PrintBleedSpec {
  const { width, height } = artboardSize(platformSpec(platform).designType);
  const bleedPx = Math.round(PRINT_BLEED_INCHES * PRINT_NOMINAL_DPI);
  return {
    platform,
    bleedInches: PRINT_BLEED_INCHES,
    dpi: PRINT_NOMINAL_DPI,
    bleedPx,
    trimWidthPx: width,
    trimHeightPx: height,
    bleedWidthPx: width + bleedPx * 2,
    bleedHeightPx: height + bleedPx * 2,
  };
}

for (const platform of PRINT_BLEED_PLATFORMS) {
  if (!(platform in AD_PLATFORM_SPECS)) throw new Error(`Unknown print platform: ${platform}`);
}

/**
 * Builds a real bleed-extended CanvasDocument: a layer whose un-shifted bounds exactly cover
 * the ORIGINAL (trim-size) canvas — a genuine full-bleed background/photo, the way
 * buildArchetypeLayers' own "bg" layer is always built — is stretched to cover the new, larger
 * bleed canvas instead of leaving a visible gap once the physical print is trimmed. Every other
 * layer (headline, CTA, …) is shifted inward by the bleed margin so its position relative to
 * the TRIM edge is exactly preserved — content never silently moves relative to the design the
 * user actually approved.
 */
export function addBleedToCanvas(canvas: CanvasDocument, platform: PrintBleedPlatform): { canvas: CanvasDocument; spec: PrintBleedSpec } {
  const spec = printBleedSpec(platform);
  const page = canvas.pages[0]!;
  const isFullBleedLayer = (l: CanvasLayer) => l.x === 0 && l.y === 0 && l.width === page.width && l.height === page.height;
  const layers: CanvasLayer[] = page.layers.map((l) =>
    isFullBleedLayer(l)
      ? { ...l, x: 0, y: 0, width: spec.bleedWidthPx, height: spec.bleedHeightPx }
      : { ...l, x: l.x + spec.bleedPx, y: l.y + spec.bleedPx },
  );
  const nextPage = { ...page, width: spec.bleedWidthPx, height: spec.bleedHeightPx, layers };
  const bled = canvasDocumentSchema.parse({
    ...canvas,
    width: spec.bleedWidthPx,
    height: spec.bleedHeightPx,
    layers,
    pages: canvas.pages.map((p) => (p.id === page.id ? nextPage : p)),
  });
  return { canvas: bled, spec };
}

// ---------------------------------------------------------------------------
// A minimal, self-contained single-page PDF with real TrimBox/BleedBox/MediaBox — the actual
// page-box metadata print software (imposition tools, RIPs) looks for, not just a flat image.
// Deliberately separate from export-pack.ts's own multi-page PDF builder (which has no box
// metadata and is used for the ordinary, non-print "export as PDF" button) rather than
// overloading that already-tested function with print-specific semantics.
// ---------------------------------------------------------------------------

function pxToPt(px: number, dpi: number): number {
  return (px / dpi) * 72;
}

/** Builds the raw PDF bytes for one print-ready page embedding a JPEG at the bleed size, with
 * a real TrimBox inset by the bleed margin and a BleedBox/MediaBox at the full bleed size —
 * pure, takes already-encoded JPEG bytes, no DOM dependency so it is directly unit-testable. */
export function buildPrintReadyPdfBytes(spec: PrintBleedSpec, jpeg: Uint8Array): Uint8Array {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let pos = 0;
  const write = (data: string | Uint8Array) => {
    const b = typeof data === "string" ? enc.encode(data) : data;
    chunks.push(b);
    pos += b.length;
  };
  const offsets: number[] = [0];
  const startObj = () => {
    offsets.push(pos);
    return offsets.length - 1;
  };

  const mediaWidthPt = pxToPt(spec.bleedWidthPx, spec.dpi);
  const mediaHeightPt = pxToPt(spec.bleedHeightPx, spec.dpi);
  const bleedPt = pxToPt(spec.bleedPx, spec.dpi);
  // TrimBox sits inset from the bleed edge by the bleed margin on every side — the real final
  // cut line, in PDF page-space (origin bottom-left, same convention /MediaBox already uses).
  const trimBox = `[${bleedPt.toFixed(2)} ${bleedPt.toFixed(2)} ${(mediaWidthPt - bleedPt).toFixed(2)} ${(mediaHeightPt - bleedPt).toFixed(2)}]`;
  const bleedBox = `[0 0 ${mediaWidthPt.toFixed(2)} ${mediaHeightPt.toFixed(2)}]`;

  write("%PDF-1.4\n");
  startObj();
  write(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  startObj();
  write(`2 0 obj\n<< /Type /Pages /Kids [5 0 R] /Count 1 >>\nendobj\n`);
  startObj();
  write(
    `3 0 obj\n<< /Type /XObject /Subtype /Image /Width ${spec.bleedWidthPx} /Height ${spec.bleedHeightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
  );
  write(jpeg);
  write(`\nendstream\nendobj\n`);
  const content = `q\n${mediaWidthPt.toFixed(2)} 0 0 ${mediaHeightPt.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = enc.encode(content);
  startObj();
  write(`4 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  write(contentBytes);
  write(`\nendstream\nendobj\n`);
  startObj();
  write(
    `5 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${mediaWidthPt.toFixed(2)} ${mediaHeightPt.toFixed(2)}] /TrimBox ${trimBox} /BleedBox ${bleedBox} /Contents 4 0 R /Resources << /XObject << /Im0 3 0 R >> >> >>\nendobj\n`,
  );

  const xrefPos = pos;
  write(`xref\n0 ${offsets.length}\n`);
  write(`0000000000 65535 f \n`);
  for (let i = 1; i < offsets.length; i++) write(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  write(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

  const out = new Uint8Array(pos);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

/** Full browser-side export: adds real bleed, rasterizes it through the existing, already-
 * tested canvas-2D renderer (never a second rendering path), encodes JPEG, and writes the
 * real print-ready PDF bytes. */
export async function exportPrintReadyPdfBlob(
  canvas: CanvasDocument,
  platform: PrintBleedPlatform,
): Promise<{ blob: Blob; spec: PrintBleedSpec } | { error: string }> {
  if (typeof document === "undefined") return { error: "Print export needs a browser." };
  const { canvas: bled, spec } = addBleedToCanvas(canvas, platform);
  const pngDataUrl = await exportCanvasToPngDataUrlAsync(bled, 1, bled.pages[0]!.id);
  if (!pngDataUrl) return { error: "Could not render this design for print." };
  const jpegDataUrl = await pngDataUrlToJpegDataUrl(pngDataUrl, 0.95);
  if (!jpegDataUrl) return { error: "Could not encode this design for print." };
  const b64 = jpegDataUrl.split(",")[1] ?? "";
  const bin = atob(b64);
  const jpeg = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) jpeg[i] = bin.charCodeAt(i);
  try {
    const pdfBytes = buildPrintReadyPdfBytes(spec, jpeg);
    const copy = new Uint8Array(pdfBytes.byteLength);
    copy.set(pdfBytes);
    return { blob: new Blob([copy], { type: "application/pdf" }), spec };
  } catch {
    return { error: "Could not build the print-ready PDF." };
  }
}
