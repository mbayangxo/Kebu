import { z } from "zod";

// Cutout Studio passes its 1600px working copy, including local files with no public URL.
export const segmentSource = z.union([
  z.string().trim().url().max(2000),
  z.string().max(16 * 1024 * 1024).startsWith("data:image/png;base64,"),
]);
export function readSegmentUpload(source: string) {
  if (!source.startsWith("data:image/png;base64,")) return null;
  const raw = Buffer.from(source.slice(22), "base64");
  if (raw.length < 24 || raw.readUInt32BE(0) !== 0x89504e47 ||
      raw.readUInt32BE(16) > 1600 || raw.readUInt32BE(20) > 1600) {
    throw new Error("Invalid working image.");
  }
  return raw;
}

// Remote callers may use only this project's public or signed storage objects.
// Other images can be opened in Cutout Studio and sent as a bounded working copy.
export async function loadSegmentSource(source: string) {
  const upload = readSegmentUpload(source);
  if (upload) return upload;
  const url = new URL(source);
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!project || url.protocol !== "https:" || url.origin !== new URL(project).origin ||
      !/^\/storage\/v1\/object\/(public|sign)\//.test(url.pathname) || url.username || url.password) {
    throw new Error("Choose an image from Kebu storage or open a local photo.");
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: "error" });
  if (!response.ok || !response.body) throw new Error("Could not load the working image.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 12 * 1024 * 1024) {
      await reader.cancel();
      throw new Error("Image is too large.");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}
