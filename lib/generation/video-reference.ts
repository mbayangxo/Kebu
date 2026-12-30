import "server-only";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FFMPEG_PATH, FFPROBE_PATH } from "@/lib/studio/video-render";
import { trustedMediaUrl } from "./trusted-media";
import type { ReviewImage } from "./provider";

/**
 * Video-based animation references (spec §2.1/§3/§7.1): a customer's own
 * uploaded video — e.g. from `/api/projects/[id]/assets/upload`'s existing
 * `kind: "video"` support, already a real, generic, trusted-storage upload
 * path; no new upload endpoint was built here, reusing that one exactly.
 *
 * **Honest, precise scope — read before assuming more than this does.**
 * This extracts a fixed number of representative still frames from the
 * video and feeds them through the exact same multi-reference-image
 * pipeline `lib/generation/reference-images.ts`'s screenshot path and
 * this session's website-url-reference.ts both already use
 * (`PipelineData.referenceImages`, the real `multiReferenceClause`
 * instruction §28.6 already built). That is genuinely useful — a model
 * given 4 frames spread across a clip's duration can infer composition,
 * mood, and roughly how a layout changes over time — but it is **not**
 * spec §3's full "motion reconstruction" requirement, which calls for
 * actually inferring and rebuilding the implied animation as real native
 * parallax/interaction. That step needs a live model to look at the
 * frames and decide what motion they imply; this module supplies the
 * frames a live model would need for that, it does not perform the
 * inference itself (there is no live AI credential in any sandbox this
 * session can reach, so that inference step is exactly as unverified here
 * as every other generation path in this codebase). Stated plainly so
 * this is never read as "video references are fully solved."
 */

const MAX_VIDEO_BYTES = 50_000_000; // matches SITE_ASSET_SPECS.video's own real upload cap exactly
const MAX_FRAME_BYTES = 1_500_000; // matches reference-images.ts's own per-image cap
const FRAME_COUNT = 4; // matches the existing 4-reference-image cap
const DOWNLOAD_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = 10_000;
const EXTRACT_TIMEOUT_MS = 10_000;

export type VideoReferenceResult = { images: ReviewImage[]; warnings: string[] };

function run(bin: string, args: string[], timeoutMs: number): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => { if (!settled) { settled = true; child.kill("SIGKILL"); resolve({ code: 1, stdout: Buffer.alloc(0), stderr: "timed out" }); } }, timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.on("error", () => { if (!settled) { settled = true; clearTimeout(timer); resolve({ code: 1, stdout: Buffer.alloc(0), stderr: "spawn failed" }); } });
    child.on("close", (code) => { if (!settled) { settled = true; clearTimeout(timer); resolve({ code: code ?? 1, stdout: Buffer.concat(chunks), stderr }); } });
  });
}

async function probeDurationSeconds(ffprobePath: string, filePath: string): Promise<number | null> {
  const result = await run(ffprobePath, ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath], PROBE_TIMEOUT_MS);
  if (result.code !== 0) return null;
  const seconds = Number(result.stdout.toString().trim());
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

async function extractFrame(ffmpegPath: string, filePath: string, timestampSec: number, outputPath: string, quality: number): Promise<boolean> {
  const result = await run(ffmpegPath, ["-y", "-ss", timestampSec.toFixed(3), "-i", filePath, "-frames:v", "1", "-q:v", String(quality), outputPath], EXTRACT_TIMEOUT_MS);
  return result.code === 0;
}

/**
 * Downloads a trusted video reference and extracts FRAME_COUNT real JPEG
 * frames, evenly spaced across its real (ffprobe-measured) duration —
 * never the first/last instant, which is often a black or transitional
 * frame. Every failure mode becomes a warning, never a thrown error,
 * mirroring fetchReferenceImages' own convention; a usable subset of
 * frames (or an honest reason there wasn't one) is always returned.
 */
export async function extractVideoReferenceFrames(rawUrl: string): Promise<VideoReferenceResult> {
  const url = trustedMediaUrl(rawUrl);
  if (!url) return { images: [], warnings: [`${rawUrl}: not a trusted media host.`] };

  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  } catch {
    return { images: [], warnings: [`${rawUrl}: could not be downloaded.`] };
  }
  if (!response.ok) return { images: [], warnings: [`${rawUrl}: could not be downloaded.`] };
  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (!contentType.startsWith("video/")) return { images: [], warnings: [`${rawUrl}: must be a video file.`] };
  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_VIDEO_BYTES) return { images: [], warnings: [`${rawUrl}: is larger than ${Math.floor(MAX_VIDEO_BYTES / 1_000_000)}MB.`] };

  let buffer: Buffer;
  try {
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength === 0) return { images: [], warnings: [`${rawUrl}: is empty.`] };
    if (bytes.byteLength > MAX_VIDEO_BYTES) return { images: [], warnings: [`${rawUrl}: is larger than ${Math.floor(MAX_VIDEO_BYTES / 1_000_000)}MB.`] };
    buffer = Buffer.from(bytes);
  } catch {
    return { images: [], warnings: [`${rawUrl}: could not be downloaded.`] };
  }

  const dir = await mkdtemp(join(tmpdir(), "kebu-video-ref-"));
  const videoPath = join(dir, "reference.bin");
  const images: ReviewImage[] = [];
  const warnings: string[] = [];
  try {
    await writeFile(videoPath, buffer);
    const duration = await probeDurationSeconds(FFPROBE_PATH, videoPath);
    if (duration === null) {
      warnings.push(`${rawUrl}: could not be read as a video.`);
      return { images, warnings };
    }
    for (let i = 0; i < FRAME_COUNT; i += 1) {
      // Evenly spaced within the clip, each offset from an edge by half a
      // slot — never frame 0 or the exact final instant, which are
      // disproportionately likely to be black/transitional on a real clip.
      const timestamp = duration * (i + 0.5) / FRAME_COUNT;
      const framePath = join(dir, `frame-${i}.jpg`);
      let ok = await extractFrame(FFMPEG_PATH, videoPath, timestamp, framePath, 4);
      let bytes = ok ? await readFile(framePath).catch(() => null) : null;
      if (bytes && bytes.byteLength > MAX_FRAME_BYTES) {
        ok = await extractFrame(FFMPEG_PATH, videoPath, timestamp, framePath, 10);
        bytes = ok ? await readFile(framePath).catch(() => null) : null;
      }
      if (!bytes || bytes.byteLength === 0) { warnings.push(`${rawUrl}: a frame near ${timestamp.toFixed(1)}s could not be extracted.`); continue; }
      if (bytes.byteLength > MAX_FRAME_BYTES) { warnings.push(`${rawUrl}: a frame near ${timestamp.toFixed(1)}s was too large to use.`); continue; }
      images.push({ data: bytes.toString("base64"), mediaType: "image/jpeg" });
    }
  } catch {
    warnings.push(`${rawUrl}: could not be processed.`);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
  if (!images.length && !warnings.length) warnings.push(`${rawUrl}: could not be used.`);
  return { images, warnings };
}
