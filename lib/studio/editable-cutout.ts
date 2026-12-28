import { z } from "zod";

// Keep the unfeathered, full-frame selection in the design, separate from
// the cropped PNG used for rendering. Never upload a local original implicitly.
const asset = z.string().url().max(500).regex(/^https?:\/\//i);
const dimension = z.number().int().min(1).max(1600);
export const editableCutoutSchema = z.object({
  original: asset, output: asset, width: dimension, height: dimension,
  feather: z.number().int().min(0).max(12),
  gzip: z.string().min(1).max(3_500_000).regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
export type EditableCutout = z.infer<typeof editableCutoutSchema>;

export async function encodeSelection(mask: Uint8Array) {
  const stream = new Blob([new Uint8Array(mask)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export async function decodeSelection(saved: EditableCutout, width: number, height: number) {
  editableCutoutSchema.parse(saved);
  if (saved.width !== width || saved.height !== height) throw Error("Source dimensions changed");
  const bytes = Uint8Array.from(atob(saved.gzip), ch => ch.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const result = new Uint8Array(width * height);
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > result.length) throw Error("Oversized mask");
      result.set(value, offset);
      offset += value.length;
    }
    if (offset !== result.length) throw Error("Incomplete mask");
    return result;
  } finally {
    await reader.cancel().catch(() => {});
  }
}
