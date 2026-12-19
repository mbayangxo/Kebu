/**
 * Server-side checks for an uploaded GLB (binary glTF 2.0) before it reaches
 * storage. The extension and browser MIME type are only hints, so the bytes decide:
 * - 12-byte header: magic "glTF", version 2, and a declared length equal to the file size;
 * - first chunk is JSON, parses, and declares asset.version "2.0";
 * - optional second chunk is BIN and stays inside the file;
 * - no external references: buffers/images may only point at the embedded BIN
 *   chunk or data: URIs. A GLB that needs sibling files would break once stored alone
 *   and would let a page make the visitor's browser fetch arbitrary URLs.
 */
export const MAX_GLB_BYTES = 25 * 1024 * 1024;
const MAGIC = 0x46546c67; // "glTF"
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

export type GlbCheck = { ok: true; meshes: number; textures: number } | { ok: false; error: string };

export function validateGlb(bytes: Uint8Array): GlbCheck {
  if (bytes.byteLength > MAX_GLB_BYTES) return { ok: false, error: "3D models can be up to 25 MB." };
  if (bytes.byteLength < 20) return { ok: false, error: "This isn't a GLB 3D model." };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC) return { ok: false, error: "This isn't a GLB 3D model. Export it from Blender or your 3D tool as glTF Binary (.glb)." };
  if (view.getUint32(4, true) !== 2) return { ok: false, error: "Only glTF 2.0 models are supported. Re-export as glTF Binary 2.0." };
  if (view.getUint32(8, true) !== bytes.byteLength) return { ok: false, error: "This GLB file is incomplete or damaged." };

  const jsonLength = view.getUint32(12, true);
  if (view.getUint32(16, true) !== JSON_CHUNK || jsonLength === 0 || 20 + jsonLength > bytes.byteLength) {
    return { ok: false, error: "This GLB file is incomplete or damaged." };
  }
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, 20 + jsonLength)));
  } catch {
    return { ok: false, error: "This GLB file is incomplete or damaged." };
  }
  const asset = doc.asset as { version?: unknown } | undefined;
  if (!asset || asset.version !== "2.0") return { ok: false, error: "Only glTF 2.0 models are supported. Re-export as glTF Binary 2.0." };

  let offset = 20 + jsonLength;
  if (offset < bytes.byteLength) {
    if (offset + 8 > bytes.byteLength) return { ok: false, error: "This GLB file is incomplete or damaged." };
    const binLength = view.getUint32(offset, true);
    if (view.getUint32(offset + 4, true) !== BIN_CHUNK || offset + 8 + binLength > bytes.byteLength) {
      return { ok: false, error: "This GLB file is incomplete or damaged." };
    }
    offset += 8 + binLength;
  }

  const external = (list: unknown) => Array.isArray(list) && list.some((item) => {
    const uri = (item as { uri?: unknown })?.uri;
    return typeof uri === "string" && !uri.startsWith("data:");
  });
  if (external(doc.buffers) || external(doc.images)) {
    return { ok: false, error: "This model links to separate texture or data files. Export as glTF Binary (.glb) with textures embedded." };
  }
  return {
    ok: true,
    meshes: Array.isArray(doc.meshes) ? doc.meshes.length : 0,
    textures: Array.isArray(doc.images) ? doc.images.length : 0,
  };
}
