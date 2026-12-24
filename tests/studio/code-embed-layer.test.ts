import { describe, expect, it } from "vitest";
import { canvasLayerSchema, defaultCanvasDocument } from "@/lib/studio/canvas-document";
import { designDocumentToComposition } from "@/lib/studio/design-to-composition";

/**
 * Covers the Builder/Studio <-> Kebu Code integration slice: a Studio canvas
 * layer that embeds a point-in-time snapshot of a real Kebu Code project.
 * This is real integration — the embed carries the project's actual saved
 * `index.html`/`styles.css`/`app.js`, which the inspector runs for real in
 * the same sandboxed iframe Kebu Code's own workspace uses — not a mock of
 * one system referencing the other.
 */
describe("Studio Kebu Code embed layer", () => {
  const files = {
    "index.html": '<!doctype html><html><head><link rel="stylesheet" href="styles.css"></head><body><button id="b">Go</button><script src="app.js"></script></body></html>',
    "styles.css": "button { color: red; }",
    "app.js": "document.getElementById('b').onclick = () => {};",
  };

  it("accepts a real embed snapshot and rejects a bad project id", () => {
    const parsed = canvasLayerSchema.safeParse({
      id: "ly_embed",
      type: "embed",
      name: "Kebu Code",
      x: 0,
      y: 0,
      width: 320,
      height: 240,
      embedKind: "kebu_code",
      embedProjectId: "7c9b6e2a-1111-4b2b-9c3d-000000000001",
      embedProjectTitle: "My storefront app",
      embedRevision: 3,
      embedSnapshot: files,
    });
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.type).toBe("embed");
    expect(parsed.data.embedSnapshot?.["app.js"]).toContain("onclick");

    const invalid = canvasLayerSchema.safeParse({
      id: "ly_embed_bad",
      type: "embed",
      name: "Kebu Code",
      x: 0, y: 0, width: 320, height: 240,
      embedProjectId: "not-a-uuid",
    });
    expect(invalid.success).toBe(false);
  });

  it("allows an embed layer with no snapshot yet (e.g. a project that was deleted)", () => {
    const parsed = canvasLayerSchema.safeParse({
      id: "ly_embed_empty",
      type: "embed",
      name: "Kebu Code",
      x: 0, y: 0, width: 320, height: 240,
    });
    expect(parsed.success).toBe(true);
  });

  it("is skipped by the design-to-video conversion, which has no timeline representation for a live app embed", () => {
    const doc = defaultCanvasDocument("instagram_post");
    const first = doc.pages[0]!;
    const embedLayer = canvasLayerSchema.parse({
      id: "ly_embed_video",
      type: "embed",
      name: "Kebu Code",
      x: 0, y: 0, width: 320, height: 240,
      embedKind: "kebu_code",
      embedProjectId: "7c9b6e2a-1111-4b2b-9c3d-000000000002",
      embedProjectTitle: "App",
      embedRevision: 1,
      embedSnapshot: files,
    });
    const withEmbed = {
      ...doc,
      pages: [{ ...first, layers: [...first.layers, embedLayer] }, ...doc.pages.slice(1)],
    };

    const withoutEmbedComposition = designDocumentToComposition(doc);
    const withEmbedComposition = designDocumentToComposition(withEmbed);

    // Same clip count as the version without the embed layer — the embed
    // contributed zero clips, it did not crash or silently get miscast into
    // one of the video-layer types.
    expect(withEmbedComposition.clips.length).toBe(withoutEmbedComposition.clips.length);
    expect(withEmbedComposition.clips.some(clip => clip.sourceDesignLayerId === "ly_embed_video")).toBe(false);
  });
});
