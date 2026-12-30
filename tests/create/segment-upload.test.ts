import { expect, it, vi } from "vitest";
import sharp from "sharp";
import { readSegmentUpload, loadSegmentSource } from "@/lib/create/segment-upload";
import { POST } from "@/app/api/create/segment/route";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/admin/assert-admin-cookie", () => ({ assertSameOriginMutation: () => null }));
vi.mock("@/lib/api-guard", () => ({ builderRateLimit: () => null }));
vi.mock("@/lib/create/auth", () => ({ requireUser: () => ({ user: { id: "local" } }) }));
vi.mock("@/lib/create/segmentation-engine", () => ({
  autoSegmentAtPoint: async (pixels: Uint8Array, w: number, h: number, x: number, y: number) => {
    expect([pixels.length, w, h, x, y]).toEqual([8, 2, 1, 1, 0]);
    return { mask: new Uint8Array([0,255]), model: "slimsam-point" };
  },
}));

it("round trips a local PNG with point coordinates into a kept mask", async () => {
  const bytes = await sharp({ create: { width: 2, height: 1, channels: 3, background: "red" } }).png().toBuffer();
  const imageUrl = "data:image/png;base64," + bytes.toString("base64");
  expect(readSegmentUpload(imageUrl)).toEqual(bytes);
  const response = await POST(new Request("http://localhost/", { method: "POST",
    body: JSON.stringify({ mode: "point", point: { x: 1, y: 0 }, imageUrl }) }));
  expect(response.status).toBe(200);
  const { maskPngBase64 } = await response.json();
  const result = await sharp(Buffer.from(maskPngBase64,"base64")).greyscale().raw().toBuffer();
  expect([...result]).toEqual([0,255]);
});

it("rejects malformed or oversized working copies", () => {
  expect(() => readSegmentUpload("data:image/png;base64,bad")).toThrow();
  const bad = Buffer.alloc(24);
  bad.writeUInt32BE(0x89504e47);
  bad.writeUInt32BE(1601,16);
  expect(() => readSegmentUpload("data:image/png;base64," + bad.toString("base64"))).toThrow();
});

it("only fetches objects from the configured storage origin", async () => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.example");
  const fetcher = vi.fn(async () => new Response("image"));
  vi.stubGlobal("fetch", fetcher);
  try {
    await expect(loadSegmentSource("https://other.example/storage/v1/object/public/a")).rejects.toThrow();
    await expect(loadSegmentSource("https://project.example/other")).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    expect((await loadSegmentSource("https://project.example/storage/v1/object/sign/a")).toString()).toBe("image");
    expect(fetcher).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({redirect:"error"}));
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
