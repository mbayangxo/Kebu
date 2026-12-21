import { MAX_MODEL_BYTES } from "./model-camera";

/** Streams a model with a hard byte cap, so an oversized upload can't stall the page. */
export async function fetchModel(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok || !response.body) throw new Error("unavailable");
  const declared = Number(response.headers.get("content-length") ?? 0);
  if (declared > MAX_MODEL_BYTES) throw new Error("too-large");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_MODEL_BYTES) { await reader.cancel(); throw new Error("too-large"); }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) { out.set(c, offset); offset += c.byteLength; }
  return out.buffer;
}
