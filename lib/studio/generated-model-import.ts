import "server-only";
import { createHash } from "node:crypto";
import { MAX_GLB_BYTES, validateGlb } from "@/lib/create/glb-validate";
import { studioResultUrl } from "@/lib/studio/fal-media";

export function generatedModelAssetId(projectId: string, jobId: string) {
  const bytes = createHash("sha256").update(`kebu:generated-glb:${projectId}:${jobId}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x80;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

export async function downloadGeneratedModel(resultUrl: string) {
  const url = studioResultUrl("model", { model_glb: { url: resultUrl } });
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(25_000), cache: "no-store" });
  if (!response.ok || !response.body) throw new Error("This generated file could not be downloaded.");
  if (Number(response.headers.get("content-length")) > MAX_GLB_BYTES) {
    await response.body.cancel();
    throw new Error("The generated model exceeds the 25 MB limit.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_GLB_BYTES) {
        await reader.cancel();
        throw new Error("The generated model exceeds the 25 MB limit.");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const data = Buffer.concat(chunks);
  const check = validateGlb(data);
  if (!check.ok) throw new Error(check.error);
  return data;
}
