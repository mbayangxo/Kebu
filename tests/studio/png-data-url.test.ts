import { describe, expect, it } from "vitest";
import { pngDataUrlToFile } from "@/lib/studio/png-data-url";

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

  it("defaults the filename to image.png", () => {
    const result = pngDataUrlToFile(pngDataUrl);
    if (!("file" in result)) throw new Error("expected a file");
    expect(result.file.name).toBe("image.png");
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
