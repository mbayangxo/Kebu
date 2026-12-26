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
