import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { downloadGeneratedModel, generatedModelAssetId } from "@/lib/studio/generated-model-import";
import { MAX_GLB_BYTES } from "@/lib/create/glb-validate";

const fixture = readFileSync("public/demo/3d/textured-box.glb");
const provider = "https://v3b.fal.media/files/model.glb";

afterEach(() => vi.unstubAllGlobals());

describe("Studio to Builder model import", () => {
  it("downloads and validates a self-contained GLB with redirects disabled", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(new Uint8Array(fixture)));
    vi.stubGlobal("fetch", fetch);
    await expect(downloadGeneratedModel(provider)).resolves.toEqual(fixture);
    expect(fetch).toHaveBeenCalledWith(provider, expect.objectContaining({ redirect: "error", cache: "no-store" }));
  });

  it("does not fetch off-provider URLs", async () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await expect(downloadGeneratedModel("https://fal.media.example.test/model.glb")).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects invalid bytes and stops downloading oversized streamed output", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("not a model"))
      .mockResolvedValueOnce(new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(MAX_GLB_BYTES + 1));
          controller.close();
        },
      })));
    vi.stubGlobal("fetch", fetch);
    await expect(downloadGeneratedModel(provider)).rejects.toThrow(/GLB/i);
    await expect(downloadGeneratedModel(provider)).rejects.toThrow(/25 MB/i);
  });

  it("assigns a stable asset ID per project and job", () => {
    const id = generatedModelAssetId("project-one", "job");
    expect(id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-8[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
    expect(generatedModelAssetId("project-one", "job")).toBe(id);
    expect(generatedModelAssetId("project-two", "job")).not.toBe(id);
  });
});
