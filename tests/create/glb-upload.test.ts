import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { MAX_GLB_BYTES, validateGlb } from "@/lib/create/glb-validate";

const fixture = new Uint8Array(readFileSync("public/demo/3d/textured-box.glb"));

/** Builds a GLB from a JSON document (and optional BIN payload). */
function glb(doc: unknown, bin = new Uint8Array(0)) {
  let json = new TextEncoder().encode(JSON.stringify(doc));
  json = Uint8Array.from([...json, ...Array((4 - (json.length % 4)) % 4).fill(0x20)]);
  const binPadded = Uint8Array.from([...bin, ...Array((4 - (bin.length % 4)) % 4).fill(0)]);
  const total = 12 + 8 + json.length + (bin.length ? 8 + binPadded.length : 0);
  const out = new Uint8Array(total);
  const v = new DataView(out.buffer);
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, total, true);
  v.setUint32(12, json.length, true); v.setUint32(16, 0x4e4f534a, true); out.set(json, 20);
  if (bin.length) { const o = 20 + json.length; v.setUint32(o, binPadded.length, true); v.setUint32(o + 4, 0x004e4942, true); out.set(binPadded, o + 8); }
  return out;
}

describe("GLB signature and content checks", () => {
  test("accepts a real textured GLB", () => {
    expect(validateGlb(fixture)).toEqual({ ok: true, meshes: 1, textures: 1 });
  });
  test("rejects renamed images, wrong versions, truncation and bad JSON", () => {
    const png = new Uint8Array(readFileSync("public/templates/maylecor/logo-small.png"));
    expect(validateGlb(png).ok).toBe(false);
    const v1 = fixture.slice(); new DataView(v1.buffer).setUint32(4, 1, true);
    expect(validateGlb(v1)).toMatchObject({ ok: false, error: expect.stringContaining("glTF 2.0") });
    expect(validateGlb(fixture.subarray(0, fixture.length - 4)).ok).toBe(false);
    const broken = glb({ asset: { version: "2.0" } }); broken[20] = 0x7b; broken[21] = 0x7b;
    expect(validateGlb(broken).ok).toBe(false);
    expect(validateGlb(glb({ asset: { version: "1.0" } })).ok).toBe(false);
    expect(validateGlb(new Uint8Array(8)).ok).toBe(false);
  });
  test("rejects models that reference external files", () => {
    expect(validateGlb(glb({ asset: { version: "2.0" }, buffers: [{ uri: "https://evil.example/data.bin", byteLength: 4 }] })).ok).toBe(false);
    expect(validateGlb(glb({ asset: { version: "2.0" }, images: [{ uri: "texture.png" }] })).ok).toBe(false);
    expect(validateGlb(glb({ asset: { version: "2.0" }, images: [{ uri: "data:image/png;base64,AA==" }] })).ok).toBe(true);
  });
  test("rejects a BIN chunk that runs past the file", () => {
    const g = glb({ asset: { version: "2.0" } }, new Uint8Array([1, 2, 3, 4]));
    new DataView(g.buffer).setUint32(20 + (g.length - 20 - 12), 400, true);
    expect(validateGlb(g).ok).toBe(false);
  });
  test("enforces the size cap before parsing", () => {
    expect(validateGlb(new Uint8Array(MAX_GLB_BYTES + 1))).toMatchObject({ ok: false, error: "3D models can be up to 25 MB." });
  });
});

// ---- Upload route: tenant authorization and storage boundary ----------------
const storageUpload = vi.fn();
const insert = vi.fn();
const access = vi.fn();
vi.mock("@/lib/create/auth", () => ({
  requireUser: async () => ({ supabase: {}, user: { id: "user-1", email: "a@example.com" } }),
  logCreate: () => {},
}));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));
vi.mock("@/lib/create/project-access", () => ({
  assertProjectEditorAccess: (...args: unknown[]) => access(...args),
  dbForProjectAccess: () => ({ from: () => ({ insert }) }),
}));
vi.mock("@/lib/opportunity/admin", () => ({
  createServiceClient: () => ({ storage: { from: () => ({
    upload: storageUpload,
    getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.example/site-assets/${path}` } }),
  }) } }),
}));

async function post(file: File, projectId = "project-1") {
  const { POST } = await import("@/app/api/projects/[id]/assets/upload/route");
  const form = new FormData();
  form.append("file", file);
  form.append("kind", "model");
  const req = new Request(`http://localhost/api/projects/${projectId}/assets/upload`, { method: "POST", body: form, headers: { "X-Kebu-Data-Mode": "normal" } });
  return POST(req, { params: Promise.resolve({ id: projectId }) });
}

describe("model upload route", () => {
  beforeEach(() => {
    storageUpload.mockReset().mockResolvedValue({ error: null });
    insert.mockReset().mockResolvedValue({ error: null });
    access.mockReset().mockResolvedValue({ via: "owner", project: { owner_id: "user-1" } });
  });

  test("a user without editor access to the project cannot upload, and storage is never touched", async () => {
    access.mockResolvedValue(null);
    const res = await post(new File([fixture], "cabin.glb", { type: "model/gltf-binary" }), "someone-elses-project");
    expect(res.status).toBe(404);
    expect(access).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ projectId: "someone-elses-project", action: "asset.upload" }));
    expect(storageUpload).not.toHaveBeenCalled();
  });

  test("a file that is not really a GLB is refused before storage, whatever its name or type", async () => {
    const png = readFileSync("public/templates/maylecor/logo-small.png");
    const res = await post(new File([png], "cabin.glb", { type: "model/gltf-binary" }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain("isn't a GLB");
    expect(storageUpload).not.toHaveBeenCalled();
  });

  test("a valid GLB is stored in the owner's project folder as model/gltf-binary", async () => {
    const res = await post(new File([fixture], "Cabin Seat.GLB", { type: "application/octet-stream" }));
    expect(res.status).toBe(200);
    const [path, , options] = storageUpload.mock.calls[0];
    expect(path).toMatch(/^user-1\/project-1\/model-\d+\.glb$/);
    expect(options).toMatchObject({ contentType: "model/gltf-binary", upsert: false });
    expect((await res.json()).url).toMatch(/\.glb$/);
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ project_id: "project-1", kind: "file" }));
  });

  test("an editor on a teammate's project uploads into the owner's folder", async () => {
    access.mockResolvedValue({ via: "member", project: { owner_id: "owner-9" } });
    await post(new File([fixture], "a.glb"));
    expect(storageUpload.mock.calls[0][0]).toMatch(/^owner-9\/project-1\//);
  });

  test("oversized models are refused before reading into storage", async () => {
    const res = await post(new File([new Uint8Array(MAX_GLB_BYTES + 1)], "huge.glb"));
    expect(res.status).toBe(400);
    expect(storageUpload).not.toHaveBeenCalled();
  });

  test("until the storage rollout is applied, the bucket's MIME refusal becomes a clear message", async () => {
    storageUpload.mockResolvedValue({ error: { message: "mime type model/gltf-binary is not supported" } });
    const res = await post(new File([fixture], "a.glb"));
    expect(res.status).toBe(500);
    expect((await res.json()).error).toBe("3D model uploads aren't enabled on this server yet. Link a public HTTPS .glb instead.");
  });
});
