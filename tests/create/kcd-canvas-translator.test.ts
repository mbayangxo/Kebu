/**
 * Real tests for the KcdDocument ↔ CanvasDocument translator (item 14's recommended
 * intermediate step — a compatibility bridge, never the full document-model merge). Builds real
 * CanvasDocuments and KcdDocuments and exercises the real conversion functions directly;
 * nothing here is a hand-typed stand-in for what the translator "should" produce.
 */
import { describe, expect, it } from "vitest";
import { canvasFromKcd, kcdFromCanvasDocument } from "@/lib/create/kcd-canvas-translator";
import { canvasLayerSchema, emptyCanvasDocument, type CanvasLayer } from "@/lib/studio/canvas-document";
import { resolveNode, type KcdDocument, type NodeId, type PageId } from "@/lib/creative-core";
import { builderRegistry } from "@/lib/create/kcd-adapter";

function layer(partial: Partial<CanvasLayer> & Pick<CanvasLayer, "id" | "type" | "x" | "y" | "width" | "height">): CanvasLayer {
  return canvasLayerSchema.parse(partial);
}

describe("kcdFromCanvasDocument", () => {
  it("translates text, image, video, rect and ellipse layers with real position/size/rotation/opacity/style fidelity", () => {
    const canvas = emptyCanvasDocument({ width: 1080, height: 1080 });
    canvas.pages[0]!.layers = [
      layer({ id: "t1", type: "text", x: 100, y: 200, width: 400, height: 80, rotation: 15, opacity: 0.8, text: "Hello world", fontFamily: "Inter", fontWeight: "700", fontSize: 48, lineHeight: 1.2, letterSpacing: 2, color: "#ff0000", textAlign: "right" }),
      layer({ id: "i1", type: "image", x: 50, y: 50, width: 300, height: 300, imageUrl: "https://example.com/a.png", objectFit: "cover", cornerRadius: 12 }),
      layer({ id: "v1", type: "video", x: 10, y: 10, width: 200, height: 150, videoUrl: "https://example.com/clip.mp4", objectFit: "contain" }),
      layer({ id: "r1", type: "rect", x: 0, y: 0, width: 1080, height: 100, fill: "#00ff00" }),
      layer({ id: "e1", type: "ellipse", x: 500, y: 500, width: 80, height: 80, fill: "#0000ff", locked: true }),
    ];
    const { document, warnings } = kcdFromCanvasDocument(canvas, { title: "Imported" });
    expect(warnings).toEqual([]);
    const nodes = Object.values(document.nodes);
    expect(nodes.filter((n) => n.type === "section")).toHaveLength(1);

    const text = nodes.find((n) => n.type === "text")!;
    expect(text.props).toMatchObject({ position: "absolute", x: 100, y: 200, elementWidth: 400, elementHeight: 80, rotation: 15, opacity: 0.8, text: "Hello world", fontFamily: "Inter", fontWeight: "700", fontSize: 48, lineHeight: 1.2, letterSpacing: 2, color: "#ff0000", align: "end" });

    const image = nodes.find((n) => n.type === "image")!;
    expect(image.props).toMatchObject({ src: "https://example.com/a.png", fit: "cover", radius: "md" });

    const video = nodes.find((n) => n.type === "video")!;
    expect(video.props).toMatchObject({ src: "https://example.com/clip.mp4", fit: "contain" });

    const groups = nodes.filter((n) => n.type === "group");
    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.props.background === "#00ff00")).toBeDefined();
    const ellipseGroup = groups.find((g) => g.props.mask === "ellipse")!;
    expect(ellipseGroup.props.background).toBe("#0000ff");
    expect(ellipseGroup.locked).toBe(true);

    // Every translated node is a genuine child of the page's one root section, not a loose node.
    const root = nodes.find((n) => n.type === "section")!;
    expect(nodes.filter((n) => n.id !== root.id).every((n) => n.parentId === root.id)).toBe(true);
  });

  it("returns layerNodeIds mapping every translated input layer's own id to its real resulting node id", () => {
    const canvas = emptyCanvasDocument({ width: 1080, height: 1080 });
    canvas.pages[0]!.layers = [
      layer({ id: "headline", type: "text", x: 0, y: 0, width: 200, height: 40, text: "Hi" }),
      layer({ id: "cta", type: "rect", x: 0, y: 0, width: 200, height: 40, fill: "#ff0000" }),
      layer({ id: "deco", type: "icon", x: 0, y: 0, width: 20, height: 20 }),
    ];
    const { document, layerNodeIds, warnings } = kcdFromCanvasDocument(canvas);
    expect(Object.keys(layerNodeIds).sort()).toEqual(["cta", "headline"]);
    expect(document.nodes[layerNodeIds.headline!]!.type).toBe("text");
    expect(document.nodes[layerNodeIds.cta!]!.type).toBe("group");
    expect(layerNodeIds.deco).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });

  it("skips icon/line/frame layers (no honest native equivalent) with a clear, specific warning — never a misleading approximation", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.layers = [
      layer({ id: "ic1", type: "icon", x: 0, y: 0, width: 20, height: 20, iconKey: "heart" }),
      layer({ id: "ln1", type: "line", x: 0, y: 0, width: 100, height: 2 }),
      layer({ id: "fr1", type: "frame", x: 0, y: 0, width: 50, height: 50, frameStyle: "polaroid" }),
    ];
    const { document, warnings } = kcdFromCanvasDocument(canvas);
    expect(Object.values(document.nodes).filter((n) => n.type !== "section")).toHaveLength(0);
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain("icon");
    expect(warnings[1]).toContain("line");
    expect(warnings[2]).toContain("frame");
  });

  it("clamps an opacity below Builder's 0.1 floor instead of silently rejecting the whole layer, and discloses it", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.layers = [layer({ id: "t1", type: "text", x: 0, y: 0, width: 100, height: 20, opacity: 0.03, text: "Faint" })];
    const { document, warnings } = kcdFromCanvasDocument(canvas);
    const text = Object.values(document.nodes).find((n) => n.type === "text")!;
    expect(text.props.opacity).toBe(0.1);
    expect(warnings.some((w) => w.includes("0.1"))).toBe(true);
  });

  it("skips a layer whose image address isn't a safe https:// or /path link, with a clear warning, and keeps translating the rest of the page", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.layers = [
      layer({ id: "i1", type: "image", x: 0, y: 0, width: 50, height: 50, imageUrl: "javascript:alert(1)" as unknown as string }),
      layer({ id: "t1", type: "text", x: 0, y: 0, width: 50, height: 20, text: "Still here" }),
    ];
    const { document, warnings } = kcdFromCanvasDocument(canvas);
    expect(Object.values(document.nodes).filter((n) => n.type === "image")).toHaveLength(0);
    expect(Object.values(document.nodes).filter((n) => n.type === "text")).toHaveLength(1);
    expect(warnings.some((w) => w.includes("image address"))).toBe(true);
  });

  it("falls back to Builder's default font/weight and discloses it when Studio used one Builder doesn't have", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.layers = [layer({ id: "t1", type: "text", x: 0, y: 0, width: 100, height: 20, text: "Hi", fontFamily: "Comic Sans MS", fontWeight: "950" })];
    const { document, warnings } = kcdFromCanvasDocument(canvas);
    const text = Object.values(document.nodes).find((n) => n.type === "text")!;
    expect(text.props.fontFamily).toBeUndefined();
    expect(text.props.fontWeight).toBeUndefined();
    expect(warnings.some((w) => w.includes("Comic Sans MS"))).toBe(true);
    expect(warnings.some((w) => w.includes("950"))).toBe(true);
  });

  it("discloses (not silently drops) a layer's Studio group association, since nesting isn't preserved by this translator yet", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.layers = [layer({ id: "t1", type: "text", x: 0, y: 0, width: 100, height: 20, text: "Grouped", groupId: "g1" })];
    const { warnings } = kcdFromCanvasDocument(canvas);
    expect(warnings.some((w) => w.includes("group"))).toBe(true);
  });

  it("translates a multi-page Studio document into one native page per canvas page, in order", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.name = "Cover";
    canvas.pages[0]!.layers = [layer({ id: "t1", type: "text", x: 0, y: 0, width: 100, height: 20, text: "Page 1" })];
    canvas.pages.push({ ...canvas.pages[0]!, id: "page-2", name: "Back", layers: [layer({ id: "t2", type: "text", x: 0, y: 0, width: 100, height: 20, text: "Page 2" })] });
    const { document } = kcdFromCanvasDocument(canvas);
    expect(document.pages).toHaveLength(2);
    expect(document.pages[0]!.title).toBe("Cover");
    expect(document.pages[1]!.title).toBe("Back");
    const textOnPage = (pageId: PageId) => Object.values(document.nodes).find((n) => n.pageId === pageId && n.type === "text")!.props.text;
    expect(textOnPage(document.pages[0]!.id)).toBe("Page 1");
    expect(textOnPage(document.pages[1]!.id)).toBe("Page 2");
  });

  it("the translated document is a real, independently valid KcdDocument — re-parses cleanly, same guarantee decomposeLegacySection's own output gets", () => {
    const canvas = emptyCanvasDocument({ width: 400, height: 400 });
    canvas.pages[0]!.layers = [layer({ id: "t1", type: "text", x: 0, y: 0, width: 100, height: 20, text: "Valid" })];
    const { document } = kcdFromCanvasDocument(canvas);
    for (const node of Object.values(document.nodes)) {
      const definition = builderRegistry.get(node.type);
      expect(definition, node.type).toBeDefined();
      expect(definition!.propsSchema.safeParse(resolveNode(node, "desktop", definition)).success, node.type).toBe(true);
    }
  });
});

describe("canvasFromKcd", () => {
  function fixtureKcd(): { document: KcdDocument; pageId: PageId } {
    const canvas = emptyCanvasDocument({ width: 600, height: 600 });
    canvas.pages[0]!.layers = [
      layer({ id: "t1", type: "text", x: 20, y: 30, width: 200, height: 40, rotation: 5, opacity: 0.9, text: "Round trip", fontFamily: "Oswald", color: "#112233", textAlign: "center" }),
      layer({ id: "r1", type: "rect", x: 0, y: 0, width: 600, height: 50, fill: "#abcdef" }),
    ];
    const { document } = kcdFromCanvasDocument(canvas);
    return { document, pageId: document.pages[0]!.id };
  }

  it("converts a native page's free-standing elements back into real Studio layers", () => {
    const { document, pageId } = fixtureKcd();
    const { canvas, warnings } = canvasFromKcd(document, pageId, { width: 600, height: 600 });
    expect(warnings).toEqual([]);
    expect(canvas.pages[0]!.layers).toHaveLength(2);
    const text = canvas.pages[0]!.layers.find((l) => l.type === "text")!;
    expect(text).toMatchObject({ x: 20, y: 30, width: 200, height: 40, rotation: 5, opacity: 0.9, text: "Round trip", fontFamily: "Oswald", color: "#112233", textAlign: "center" });
    const rect = canvas.pages[0]!.layers.find((l) => l.type === "rect")!;
    expect(rect.fill).toBe("#abcdef");
  });

  it("skips a flow-positioned (non-absolute) node — Studio has no equivalent layout — with a clear warning", () => {
    const { document, pageId } = fixtureKcd();
    const root = Object.values(document.nodes).find((n) => n.pageId === pageId && n.type === "section")!;
    const flowId = "flow-child" as unknown as NodeId;
    document.nodes[flowId] = { id: flowId, type: "text", typeVersion: 1, pageId, parentId: root.id, orderKey: "z", props: { text: "In flow" }, overrides: {}, version: 1 };
    const { canvas, warnings } = canvasFromKcd(document, pageId, { width: 600, height: 600 });
    expect(canvas.pages[0]!.layers.some((l) => l.text === "In flow")).toBe(false);
    expect(warnings.some((w) => w.includes("Free position"))).toBe(true);
  });

  it("round-trips through both directions and keeps the translatable subset byte-for-byte on the fields that matter", () => {
    const canvas = emptyCanvasDocument({ width: 800, height: 800 });
    canvas.pages[0]!.layers = [layer({ id: "t1", type: "text", x: 40, y: 60, width: 300, height: 60, rotation: -8, opacity: 0.75, text: "Studio to Builder and back", fontSize: 32, color: "#ff8800", textAlign: "left" })];
    const { document } = kcdFromCanvasDocument(canvas);
    const { canvas: back } = canvasFromKcd(document, document.pages[0]!.id, { width: 800, height: 800 });
    const layerBack = back.pages[0]!.layers[0]!;
    expect(layerBack).toMatchObject({ x: 40, y: 60, width: 300, height: 60, rotation: -8, opacity: 0.75, text: "Studio to Builder and back", fontSize: 32, color: "#ff8800", textAlign: "left" });
  });
});

it("keeps supported photo adjustments editable across Studio and Builder and reports limits", () => {
  const canvas = emptyCanvasDocument({ width: 800, height: 800 });
  canvas.pages[0].layers = [
    layer({ id: "photo", name: "Retouched photo", type: "image", x: 25, y: 55, width: 240, height: 320,
      imageUrl: "https://example.com/product.png", brightness: 1.2, saturation: 0, blur: 4 }),
    layer({ id: "limited", name: "Heavy edit", type: "image", x: 25, y: 440, width: 240, height: 320,
      imageUrl: "https://example.com/close-up.png", brightness: 0, saturation: 3, blur: 27, contrast: 1.2 }),
  ];
  const { document, warnings, layerNodeIds } = kcdFromCanvasDocument(canvas);
  expect(document.nodes[layerNodeIds.photo].props).toMatchObject({ brightness: 1.2, saturation: 0, blur: 4 });
  expect(document.nodes[layerNodeIds.limited].props).not.toHaveProperty("brightness");
  expect(document.nodes[layerNodeIds.limited].props).not.toHaveProperty("saturation");
  expect(document.nodes[layerNodeIds.limited].props).not.toHaveProperty("blur");
  expect(warnings).toHaveLength(4);
  expect(warnings.every(warning => warning.includes("Heavy edit"))).toBe(true);
  const restored = canvasFromKcd(document, document.pages[0].id).canvas.pages[0].layers
    .find(item => item.imageUrl === "https://example.com/product.png");
  expect(restored).toMatchObject({ brightness: 1.2, saturation: 0, blur: 4 });
});
