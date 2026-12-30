import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";

export const SEGMENTATION_FIXTURES = path.join(process.cwd(), "tests/fixtures/segmentation");

export async function loadRgbaFixture(file: string) {
  const buf = readFileSync(path.join(SEGMENTATION_FIXTURES, file));
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { pixels: new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width: info.width, height: info.height };
}
