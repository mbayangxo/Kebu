import "server-only";
import { createFalClient } from "@fal-ai/client";
import { z } from "zod";

export const studioMediaKind = z.enum(["image", "video", "model"]);
export type StudioMediaKind = z.infer<typeof studioMediaKind>;

const models = {
  image: "fal-ai/flux/schnell",
  video: "fal-ai/minimax/video-01",
  model: "fal-ai/trellis-2",
} as const;

export function studioMediaConfig(userId: string) {
  const credentials = process.env.FAL_KEY?.trim();
  const owners = process.env.KEBU_AI_MEDIA_OWNER_IDS?.split(",").map((entry) => entry.trim()) ?? [];
  const limit = Number(process.env.KEBU_AI_MEDIA_DAILY_LIMIT);
  if (!credentials || !owners.includes(userId) || !Number.isInteger(limit) || limit < 1 || limit > 30) return null;
  return { credentials, limit };
}

export function studioSourceImage(source: string): Blob {
  const parsed = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/]+={0,2})$/.exec(source);
  if (!parsed) throw new Error("Choose a PNG or JPEG image.");
  const mime = parsed[1];
  const bytes = Buffer.from(parsed[2], "base64");
  const png = [137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => bytes[index] === byte);
  const jpeg = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (bytes.length < 12 || bytes.length > 2_500_000 || !(mime === "image/png" ? png : jpeg)) {
    throw new Error("Choose a valid PNG or JPEG image under 2.5 MB.");
  }
  return new Blob([new Uint8Array(bytes)], { type: mime });
}

export function studioResultUrl(kind: StudioMediaKind, result: unknown) {
  const file = z.object({ url: z.string().max(2048).url() });
  const schema = kind === "image" ? z.object({ images: z.array(file).min(1) })
    : kind === "video" ? z.object({ video: file }) : z.object({ model_glb: file });
  const data = schema.parse(result);
  const url = new URL("images" in data ? data.images[0]!.url : "video" in data ? data.video.url : data.model_glb.url);
  if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !(url.hostname === "fal.media" || url.hostname.endsWith(".fal.media"))) {
    throw new Error("Unexpected provider media URL.");
  }
  return url.href;
}

export async function submitStudioMedia(credentials: string, kind: StudioMediaKind, prompt: string, image?: Blob) {
  const fal = createFalClient({ credentials });
  if (kind === "model" && !image) throw new Error("A source image is required.");
  const input = image ? { image_url: await fal.storage.upload(image), resolution: 512 as const, decimation_target: 50000, texture_size: 1024 as const }
    : kind === "image" ? { prompt, num_images: 1, image_size: "landscape_4_3" as const } : { prompt };
  const receipt = await fal.queue.submit(models[kind], { input, startTimeout: 180, headers: { "X-Fal-No-Retry": "1" } });
  return z.string().uuid().parse(receipt.request_id);
}

export async function pollStudioMedia(credentials: string, kind: StudioMediaKind, requestId: string) {
  const fal = createFalClient({ credentials });
  const status = await fal.queue.status(models[kind], { requestId });
  if (status.status === "IN_QUEUE") return { state: "queued" as const };
  if (status.status === "IN_PROGRESS") return { state: "running" as const };
  const result = await fal.queue.result(models[kind], { requestId });
  return { state: "succeeded" as const, result_url: studioResultUrl(kind, result.data) };
}
