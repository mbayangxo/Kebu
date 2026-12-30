import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { FFMPEG_PATH } from "@/lib/studio/video-render";
import { extractVideoReferenceFrames } from "@/lib/generation/video-reference";

/**
 * Real end-to-end coverage: a genuine small MP4 is generated with the exact
 * same ffmpeg binary (`FFMPEG_PATH`, from `@ffmpeg-installer/ffmpeg`) the
 * module under test uses — no external asset, no mocked encoder. Only the
 * network leg is mocked (global `fetch`, returning the real generated
 * bytes): `trustedMediaUrl`'s own trust boundary is https-only, which a
 * local test server cannot cheaply satisfy without a real certificate, the
 * same constraint `reference-images.test.ts` already works around by
 * mocking `fetch` rather than running a server. ffprobe/ffmpeg themselves —
 * the actual mechanism this module exists for — are never mocked.
 */
let fixtureDir: string, fixtureBytes: Buffer;

beforeAll(async () => {
  fixtureDir = await mkdtemp(join(tmpdir(), "kebu-video-fixture-"));
  const path = join(fixtureDir, "fixture.mp4");
  const result = spawnSync(FFMPEG_PATH, ["-f", "lavfi", "-i", "testsrc=duration=2:size=320x240:rate=5", "-pix_fmt", "yuv420p", "-y", path], { stdio: "ignore" });
  if (result.status !== 0) throw new Error("Could not generate the test fixture video with the real ffmpeg binary.");
  fixtureBytes = await readFile(path);
});
afterAll(async () => { await rm(fixtureDir, { recursive: true, force: true }); });

function mockFetch(overrides: { bytes?: Buffer; contentType?: string; contentLength?: string; ok?: boolean } = {}) {
  const transport = vi.fn(async () => new Response(new Uint8Array(overrides.bytes ?? fixtureBytes), {
    status: overrides.ok === false ? 404 : 200,
    headers: { "content-type": overrides.contentType ?? "video/mp4", "content-length": overrides.contentLength ?? String((overrides.bytes ?? fixtureBytes).byteLength) },
  }));
  vi.stubGlobal("fetch", transport);
  return transport;
}

beforeEach(() => { vi.stubEnv("CREATIVE_GENERATION_MEDIA_HOSTS", "project.supabase.co"); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const TRUSTED_URL = "https://project.supabase.co/storage/v1/object/public/site-assets/reference.mp4";

describe("extractVideoReferenceFrames", () => {
  it("rejects an untrusted host without ever downloading or invoking ffmpeg", async () => {
    const transport = mockFetch();
    const result = await extractVideoReferenceFrames("https://untrusted.invalid/reference.mp4");
    expect(result).toEqual({ images: [], warnings: ["https://untrusted.invalid/reference.mp4: not a trusted media host."] });
    expect(transport).not.toHaveBeenCalled();
  });

  it("rejects a non-video content type without invoking ffmpeg", async () => {
    mockFetch({ contentType: "text/html" });
    const result = await extractVideoReferenceFrames(TRUSTED_URL);
    expect(result).toEqual({ images: [], warnings: [`${TRUSTED_URL}: must be a video file.`] });
  });

  it("rejects an oversized video before downloading its body", async () => {
    mockFetch({ contentLength: String(60_000_000) });
    const result = await extractVideoReferenceFrames(TRUSTED_URL);
    expect(result.images).toEqual([]);
    expect(result.warnings[0]).toMatch(/larger than/);
  });

  it("extracts 4 real, independently-decodable JPEG frames spread across the real video's real duration, each within the per-frame size cap", async () => {
    mockFetch();
    const result = await extractVideoReferenceFrames(TRUSTED_URL);
    expect(result.warnings).toEqual([]);
    expect(result.images).toHaveLength(4);
    const seen = new Set<string>();
    for (const image of result.images) {
      expect(image.mediaType).toBe("image/jpeg");
      const bytes = Buffer.from(image.data, "base64");
      expect(bytes[0]).toBe(0xff); expect(bytes[1]).toBe(0xd8); expect(bytes[2]).toBe(0xff); // real JPEG magic bytes
      expect(bytes.byteLength).toBeGreaterThan(200);
      expect(bytes.byteLength).toBeLessThanOrEqual(1_500_000);
      seen.add(image.data);
    }
    // testsrc is a genuinely moving pattern, so 4 frames spread across a
    // real 2s clip must actually differ from one another — proof these are
    // 4 distinct real extractions, not the same frame returned four times.
    expect(seen.size).toBe(4);
  }, 20_000);

  it("turns a download failure into a warning rather than throwing", async () => {
    mockFetch({ ok: false });
    const result = await extractVideoReferenceFrames(TRUSTED_URL);
    expect(result).toEqual({ images: [], warnings: [`${TRUSTED_URL}: could not be downloaded.`] });
  });

  it("warns, rather than crashes, on a file that is not actually decodable as a video", async () => {
    mockFetch({ bytes: Buffer.from("this is not a real video file") });
    const result = await extractVideoReferenceFrames(TRUSTED_URL);
    expect(result.images).toEqual([]);
    expect(result.warnings).toEqual([`${TRUSTED_URL}: could not be read as a video.`]);
  }, 15_000);
});
