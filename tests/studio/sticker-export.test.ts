import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadStickerPng, pngDataUrlToFile, stickerToPngDataUrl } from "@/lib/studio/sticker-export";

afterEach(() => vi.unstubAllGlobals());

class LoadedImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_url: string) {
    queueMicrotask(() => this.onload?.());
  }
}
class FailingImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_url: string) {
    queueMicrotask(() => this.onerror?.());
  }
}
function canvasContext() {
  const calls: string[] = [];
  const ctx = new Proxy({ calls }, { get: (target, key) => (key === "calls" ? calls : () => calls.push(String(key))) });
  return ctx;
}

describe("stickerToPngDataUrl", () => {
  it("refuses outside a browser", async () => {
    // vitest's default environment is node, so `document` is already undefined here —
    // this covers the real, unmocked guard path, not a stub.
    const result = await stickerToPngDataUrl({});
    expect(result).toEqual({ error: "Export needs a browser." });
  });

  it("rasterizes a valid sticker spec to a PNG data URL", async () => {
    vi.stubGlobal("document", {
      createElement: () => ({ getContext: canvasContext, toDataURL: () => "data:image/png;base64,encoded" }),
    });
    vi.stubGlobal("Image", LoadedImage);
    const result = await stickerToPngDataUrl({ faceShape: "circle", eyes: "happy" });
    expect(result).toEqual({ dataUrl: "data:image/png;base64,encoded" });
  });

  it("surfaces a clear error for an invalid spec, without touching the canvas", async () => {
    const getContext = vi.fn(canvasContext);
    vi.stubGlobal("document", { createElement: () => ({ getContext, toDataURL: () => "x" }) });
    vi.stubGlobal("Image", LoadedImage);
    const result = await stickerToPngDataUrl({ faceShape: "not-a-real-shape" });
    expect(result).toEqual({ error: "This sticker's settings aren't valid." });
    expect(getContext).not.toHaveBeenCalled();
  });

  it("surfaces a clear error when the rendered SVG fails to load as an image", async () => {
    vi.stubGlobal("document", { createElement: () => ({ getContext: canvasContext, toDataURL: () => "x" }) });
    vi.stubGlobal("Image", FailingImage);
    const result = await stickerToPngDataUrl({});
    expect(result).toEqual({ error: "Could not render this sticker." });
  });

  it("respects the requested export size", async () => {
    const created: { width?: number; height?: number }[] = [];
    vi.stubGlobal("document", {
      createElement: () => {
        const el: { width?: number; height?: number; getContext: typeof canvasContext; toDataURL: () => string } = {
          getContext: canvasContext,
          toDataURL: () => "x",
        };
        created.push(el);
        return el;
      },
    });
    vi.stubGlobal("Image", LoadedImage);
    await stickerToPngDataUrl({}, 256);
    expect(created[0]?.width).toBe(256);
    expect(created[0]?.height).toBe(256);
  });
});

describe("pngDataUrlToFile", () => {
  const pngDataUrl = "data:image/png;base64,iVBORw==";

  it("decodes a PNG data URL into a real File with the right bytes, name and type", async () => {
    const result = pngDataUrlToFile(pngDataUrl, "my-sticker.png");
    expect("file" in result).toBe(true);
    if (!("file" in result)) throw new Error("expected a file");
    expect(result.file.name).toBe("my-sticker.png");
    expect(result.file.type).toBe("image/png");
    const bytes = new Uint8Array(await result.file.arrayBuffer());
    expect(Array.from(bytes)).toEqual([137, 80, 78, 71]);
  });

  it("defaults the filename to sticker.png", () => {
    const result = pngDataUrlToFile(pngDataUrl);
    if (!("file" in result)) throw new Error("expected a file");
    expect(result.file.name).toBe("sticker.png");
  });

  it("rejects a data URL that isn't image/png", () => {
    expect(pngDataUrlToFile("data:image/jpeg;base64,iVBORw==")).toEqual({ error: "Not a PNG data URL." });
    expect(pngDataUrlToFile("not a data url at all")).toEqual({ error: "Not a PNG data URL." });
  });

  it("surfaces a clear error for malformed base64 rather than throwing", () => {
    expect(pngDataUrlToFile("data:image/png;base64,not-valid-base64!!!")).toEqual({
      error: "This export could not be decoded.",
    });
  });
});

describe("downloadStickerPng", () => {
  it("does nothing outside a browser (no document)", () => {
    expect(() => downloadStickerPng("data:image/png;base64,x")).not.toThrow();
  });

  it("creates and clicks a download link with the given filename", () => {
    const click = vi.fn();
    const anchor: { href?: string; download?: string; click: () => void } = { click };
    vi.stubGlobal("document", { createElement: () => anchor });
    downloadStickerPng("data:image/png;base64,x", "my-sticker.png");
    expect(anchor.href).toBe("data:image/png;base64,x");
    expect(anchor.download).toBe("my-sticker.png");
    expect(click).toHaveBeenCalledOnce();
  });
});
