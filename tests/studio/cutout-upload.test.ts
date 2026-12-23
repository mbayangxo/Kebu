import { describe, expect, it, vi, afterEach } from "vitest";
import { buildStudioCutoutUpload, studioUploadResultFromResponse } from "@/lib/studio/cutout-upload";

describe("studioUploadResultFromResponse (COS03: Studio background removal save path)", () => {
  it("maps a successful upload response to the Cutout Studio contract", () => {
    expect(studioUploadResultFromResponse(true, { url: "https://cdn.test/cutout.png", kind: "image" })).toEqual({
      ok: true,
      url: "https://cdn.test/cutout.png",
    });
  });

  it("surfaces the server's own error message on a non-ok response", () => {
    expect(studioUploadResultFromResponse(false, { error: "File too large." })).toEqual({
      ok: false,
      error: "File too large.",
    });
  });

  it("falls back to a generic error when the server sends no error text", () => {
    expect(studioUploadResultFromResponse(false, {})).toEqual({ ok: false, error: "Upload failed." });
    expect(studioUploadResultFromResponse(false, null)).toEqual({ ok: false, error: "Upload failed." });
  });

  it("never reports success without a real url, even if the server says ok", () => {
    expect(studioUploadResultFromResponse(true, {})).toEqual({
      ok: false,
      error: "Upload succeeded but returned no file location.",
    });
    expect(studioUploadResultFromResponse(true, { url: "" })).toEqual({
      ok: false,
      error: "Upload succeeded but returned no file location.",
    });
    expect(studioUploadResultFromResponse(true, { url: 42 })).toEqual({
      ok: false,
      error: "Upload succeeded but returned no file location.",
    });
  });
});

describe("buildStudioCutoutUpload (real fetch wiring, mocked network only)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("posts the file and the design id to /api/studio/upload, and returns the saved url", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(input).toBe("/api/studio/upload");
      expect(init?.method).toBe("POST");
      expect(init?.credentials).toBe("include");
      const body = init?.body as FormData;
      expect(body.get("designId")).toBe("design-123");
      expect((body.get("file") as File).name).toBe("cutout.png");
      return new Response(JSON.stringify({ url: "https://cdn.test/saved-cutout.png" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const upload = buildStudioCutoutUpload("design-123");
    const result = await upload(new File([new Uint8Array([1, 2, 3])], "cutout.png", { type: "image/png" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, url: "https://cdn.test/saved-cutout.png" });
  });

  it("turns a rejected fetch into a visible, non-crashing error instead of throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));

    const upload = buildStudioCutoutUpload("design-123");
    const result = await upload(new File([new Uint8Array([1])], "cutout.png", { type: "image/png" }));

    expect(result).toEqual({ ok: false, error: "Network error during upload." });
  });

  it("surfaces a real 413/500-style server error rather than a generic one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: "Image exceeds the 5 MB limit." }), { status: 413 })),
    );

    const upload = buildStudioCutoutUpload("design-123");
    const result = await upload(new File([new Uint8Array([1])], "cutout.png", { type: "image/png" }));

    expect(result).toEqual({ ok: false, error: "Image exceeds the 5 MB limit." });
  });
});
