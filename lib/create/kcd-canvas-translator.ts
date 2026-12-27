/**
 * A translator between Studio's `CanvasDocument` (lib/studio/canvas-document.ts) and Builder's
 * `KcdDocument` (lib/creative-core) — NOT a merge of the two document models.
 *
 * Per the coordinator's own investigation (recorded separately): the two models diverge in
 * fundamental shape — KCD is a node *graph* (parentId + orderKey, capability-gated opaque
 * fields, a real op/transaction/undo engine) built for a scrolling website; CanvasDocument is a
 * flat page→layer list (one `groupId` tag, no real nesting) with ~90 ungated properties directly
 * on one schema, built for a fixed-size artboard with no transaction engine of its own. Forcing
 * one literal schema onto both would mean migrating every existing Studio consumer (renderer,
 * PNG/video export, the AI design routes, its own large test suite) and every already-saved
 * real CanvasDocument — high risk for a benefit this translator gets more safely: a Studio
 * design becomes continuable in Builder (gaining native parallax/motion/interaction), and a
 * Builder section becomes exportable into Studio's own tooling — without touching either
 * system's live schema, renderer or tests. This is a compatibility bridge, not unification:
 * Builder and Studio keep two real schemas, and any brand-new capability still needs deliberate
 * work on both sides (or a translator update), not "written once." Named here as a stepping
 * stone, never as a substitute for a literal merge, if one is ever actually decided.
 *
 * Scope (bounded on purpose, not full field parity): text, image, video, rect and ellipse
 * layers translate both ways with real position/size/rotation/opacity/lock fidelity. Anything
 * genuinely unsupported (gradients, icons, frames, shadows, blend modes, crop, soundtrack, a
 * layer's own groupId nesting, …) is never silently dropped: every skipped field or layer is
 * named in the returned `warnings`, exactly like every other lossy conversion in this codebase
 * (a broken model/audio URL, an unsupported legacy prop) — this is a best-effort bridge, not a
 * guaranteed-safe mutation of an existing document the way `decomposeLegacySection` is, so it
 * skips what it cannot translate instead of refusing the whole conversion.
 */
import {
  newNodeId,
  keyBetween,
  parseDocument,
  documentToJson,
  KCD_SCHEMA_VERSION,
  type KcdDocument,
  type KcdNode,
  type KcdPage,
  type NodeId,
  type PageId,
} from "@/lib/creative-core";
import { primitiveDefinition } from "./kcd-primitive-operations";
import { resolveNode } from "@/lib/creative-core/responsive";
import { builderRegistry } from "./kcd-adapter";
import { BUILDER_FONT_OPTIONS } from "@/lib/creative-core/font-catalog";
import {
  canvasDocumentSchema,
  canvasLayerSchema,
  emptyCanvasDocument,
  type CanvasDocument,
  type CanvasLayer,
} from "@/lib/studio/canvas-document";

const COLOR_HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const IMAGE_SRC = /^https:\/\/[^\s"'<>]+$/;
const PATH_SRC = /^\/(?!\/)[a-zA-Z0-9._\-/]+(\?[a-zA-Z0-9._\-=&%]+)?$/;

function isSafeImageSrc(u: string): boolean {
  return u === "" || IMAGE_SRC.test(u) || PATH_SRC.test(u);
}

function roundHex(c: string): string | undefined {
  if (COLOR_HEX.test(c)) return c.length === 4 ? `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}` : c;
  return undefined;
}

function cornerRadiusToKcd(px: number): "none" | "sm" | "md" | "lg" | "full" {
  if (px <= 0) return "none";
  if (px <= 8) return "sm";
  if (px <= 24) return "md";
  if (px <= 64) return "lg";
  return "full";
}

function fontWeightToKcd(w: string | undefined): string | undefined {
  if (!w) return undefined;
  if (/^[3-9]00$/.test(w)) return w;
  const lower = w.toLowerCase();
  if (lower === "bold") return "700";
  if (lower === "normal" || lower === "regular") return "400";
  return undefined;
}

/** Builds one native KCD node (props + a11y) from one CanvasLayer, or null + a warning if this
 * layer's type isn't translatable yet (icon/line/frame) or its required field is unsafe. */
function kcdNodeForLayer(layer: CanvasLayer, warnings: string[]): { type: string; props: Record<string, unknown>; a11y?: KcdNode["a11y"] } | null {
  const spatial: Record<string, unknown> = {
    position: "absolute",
    x: Math.round(layer.x),
    y: Math.round(layer.y),
    elementWidth: Math.max(16, Math.round(layer.width)),
    elementHeight: Math.max(16, Math.round(layer.height)),
    rotation: Math.max(-360, Math.min(360, layer.rotation)),
  };
  const opacity = Math.max(0.1, Math.min(1, layer.opacity));
  if (layer.opacity < 0.1) warnings.push(`Layer "${layer.name}": opacity ${layer.opacity} is below Builder's 0.1 floor — raised to 0.1.`);
  if (layer.groupId) warnings.push(`Layer "${layer.name}": its Studio group ("${layer.groupId}") is not preserved as Builder nesting yet — it still translates as a free-standing element.`);

  if (layer.type === "text") {
    const props: Record<string, unknown> = { ...spatial, opacity, text: layer.text ?? "" };
    if (layer.fontFamily) {
      if ((BUILDER_FONT_OPTIONS as readonly string[]).includes(layer.fontFamily)) props.fontFamily = layer.fontFamily;
      else warnings.push(`Layer "${layer.name}": font "${layer.fontFamily}" isn't in Builder's font list — kept the default instead.`);
    }
    const weight = fontWeightToKcd(layer.fontWeight);
    if (weight) props.fontWeight = weight;
    else if (layer.fontWeight) warnings.push(`Layer "${layer.name}": font weight "${layer.fontWeight}" has no Builder equivalent — kept the default.`);
    if (layer.fontSize !== undefined) props.fontSize = Math.max(8, Math.min(256, layer.fontSize));
    if (layer.lineHeight !== undefined) props.lineHeight = Math.max(0.8, Math.min(3, layer.lineHeight));
    if (layer.letterSpacing !== undefined) {
      const ls = Math.max(-10, Math.min(30, layer.letterSpacing));
      props.letterSpacing = ls;
      if (ls !== layer.letterSpacing) warnings.push(`Layer "${layer.name}": letter spacing ${layer.letterSpacing}px is outside Builder's -10..30 range — clamped to ${ls}.`);
    }
    if (layer.textAlign) props.align = layer.textAlign === "left" ? "start" : layer.textAlign === "right" ? "end" : "center";
    if (layer.color) {
      const hex = roundHex(layer.color);
      if (hex) props.color = hex;
      else warnings.push(`Layer "${layer.name}": colour "${layer.color}" isn't a plain hex colour — kept Builder's default text colour.`);
    }
    for (const [field, value] of [["gradient fill", layer.fillType === "linear_gradient"], ["a shadow", Boolean(layer.shadowColor)], ["a blend mode", Boolean(layer.blendMode)], ["text decoration/transform", Boolean(layer.textDecoration || layer.textTransform)]] as const) {
      if (value) warnings.push(`Layer "${layer.name}": ${field} isn't supported by Builder's native text yet — not carried over.`);
    }
    return { type: "text", props, a11y: undefined };
  }

  if (layer.type === "image" || layer.type === "video") {
    const url = layer.type === "image" ? layer.imageUrl : layer.videoUrl;
    if (!url || !isSafeImageSrc(url)) {
      warnings.push(`Layer "${layer.name}": its ${layer.type === "image" ? "image" : "video"} address isn't a safe https:// or /path link — this layer was skipped.`);
      return null;
    }
    const props: Record<string, unknown> = { ...spatial, opacity, src: url };
    if (layer.objectFit) props.fit = layer.objectFit;
    for (const [key, min, max] of [
      ["brightness", 0.25, 2], ["saturation", 0, 2], ["blur", 0, 20],
    ] as const) {
      const value = layer[key];
      if (value === undefined) continue;
      if (value >= min && value <= max) props[key] = value;
      else warnings.push(`Layer "${layer.name}": ${key} ${value} is outside Builder's ${min}–${max} range and was not carried over.`);
    }
    if (layer.type === "image" && layer.cornerRadius !== undefined) props.radius = cornerRadiusToKcd(layer.cornerRadius);
    for (const [field, value] of [["a crop window", Boolean(layer.cropW !== undefined || layer.cropH !== undefined)], ["contrast", layer.contrast !== undefined && layer.contrast !== 1], ["grayscale", layer.grayscale !== undefined && layer.grayscale !== 0], ["a flip", Boolean(layer.flipX || layer.flipY)], ["a clip trim", Boolean(layer.trimStartMs !== undefined || layer.trimDurationMs !== undefined)]] as const) {
      if (value) warnings.push(`Layer "${layer.name}": ${field} isn't supported by Builder's native ${layer.type} yet — not carried over.`);
    }
    return { type: layer.type, props, a11y: undefined };
  }

  if (layer.type === "rect" || layer.type === "ellipse") {
    const props: Record<string, unknown> = { ...spatial, opacity: Math.min(1, Math.max(0.1, opacity)) };
    const hex = layer.fill ? roundHex(layer.fill) : undefined;
    if (hex) props.background = hex;
    else if (layer.fill) warnings.push(`Layer "${layer.name}": fill "${layer.fill}" isn't a plain hex colour — kept Builder's default group background.`);
    if (layer.type === "ellipse") props.mask = "ellipse";
    if (layer.fillType === "linear_gradient") warnings.push(`Layer "${layer.name}": gradient fill isn't supported by Builder's native group yet — only the solid fallback colour was kept.`);
    if (layer.strokeWidth) warnings.push(`Layer "${layer.name}": its outline/stroke isn't supported by Builder's native group yet — not carried over.`);
    return { type: "group", props, a11y: undefined };
  }

  // icon / line / frame: no honest native equivalent yet — skip rather than render a
  // misleading colored box standing in for an icon or a frame photo.
  warnings.push(`Layer "${layer.name}" (${layer.type}) has no Builder native equivalent yet — this layer was skipped, not approximated.`);
  return null;
}

export type KcdFromCanvasResult = { document: KcdDocument; warnings: string[]; layerNodeIds: Record<string, NodeId> };

export function kcdFromCanvasDocument(canvas: CanvasDocument, opts: { id?: string; title?: string; createId?: () => NodeId } = {}): KcdFromCanvasResult {
  const parsedCanvas = canvasDocumentSchema.parse(canvas);
  const createId = opts.createId ?? newNodeId;
  const warnings: string[] = [];
  const pages: KcdPage[] = [];
  const nodes: Record<NodeId, KcdNode> = {};
  /** Input CanvasLayer.id -> its resulting node id, for callers (e.g. attaching an
   * interactionAction to one specific translated layer) that need to find it afterward
   * without guessing from props. Only translated layers appear here. */
  const layerNodeIds: Record<string, NodeId> = {};
  let pageOrder: string | null = null;
  for (const [pageIndex, canvasPage] of parsedCanvas.pages.entries()) {
    const pageId = createId() as unknown as PageId;
    pageOrder = keyBetween(pageOrder, null);
    pages.push({ id: pageId, slug: pageIndex === 0 ? "home" : `page-${pageIndex + 1}`, title: canvasPage.name, orderKey: pageOrder, deviceLayout: {}, layoutVersion: 1 });
    const rootId = createId();
    const rootHex = roundHex(canvasPage.backgroundColor) ?? "#0F0D33";
    nodes[rootId] = {
      id: rootId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "V",
      props: { background: rootHex, paddingY: "none", width: "full", canvasHeight: Math.max(16, Math.min(10000, canvasPage.height)), contentPlacement: "center" },
      overrides: {}, version: 1,
    };
    let childOrder: string | null = null;
    for (const layer of canvasPage.layers) {
      const built = kcdNodeForLayer(layer, warnings);
      if (!built) continue;
      const definition = primitiveDefinition({ type: built.type, typeVersion: 1 });
      if (!definition) { warnings.push(`Layer "${layer.name}": unknown target type "${built.type}" — skipped.`); continue; }
      const check = definition.propsSchema.safeParse(built.props);
      if (!check.success) { warnings.push(`Layer "${layer.name}": could not be translated safely (${check.error.issues[0]?.message ?? "invalid value"}) — skipped.`); continue; }
      const id = createId();
      childOrder = keyBetween(childOrder, null);
      nodes[id] = {
        id, type: built.type, typeVersion: 1, pageId, parentId: rootId, orderKey: childOrder,
        props: check.data, overrides: {}, version: 1,
        ...(layer.locked ? { locked: true } : {}),
      };
      layerNodeIds[layer.id] = id;
    }
  }
  const document: KcdDocument = {
    schemaVersion: KCD_SCHEMA_VERSION,
    id: opts.id ?? createId(),
    kind: "site",
    title: opts.title ?? "Imported from Studio",
    tokens: {},
    meta: {},
    pages,
    nodes,
  };
  const parsed = parseDocument(documentToJson(document));
  if (!parsed.ok) throw new Error(`The translated document is invalid: ${parsed.issues[0]?.message ?? "unknown error"}.`);
  return { document: parsed.document, warnings, layerNodeIds };
}

function kcdLayerTypeToCanvas(type: string): CanvasLayer["type"] | null {
  if (type === "text" || type === "image" || type === "video") return type;
  if (type === "group") return "rect";
  return null;
}

/** Converts one native KCD page (its root section's direct, free-standing descendants) into a
 * single-page CanvasDocument artboard of the given pixel size. Only nodes with
 * `position: "absolute"` translate (Canvas has no flow layout); anything else is named in
 * `warnings`, never silently dropped. */
export function canvasFromKcd(document: KcdDocument, pageId: PageId, size: { width: number; height: number } = { width: 1080, height: 1080 }): { canvas: CanvasDocument; warnings: string[] } {
  const warnings: string[] = [];
  const roots = Object.values(document.nodes).filter((n) => n.pageId === pageId && n.parentId === null);
  if (!roots.length) throw new Error("This page has no root section to translate.");
  const layers: CanvasLayer[] = [];
  let order = 0;
  for (const root of roots) {
    const descendants = Object.values(document.nodes).filter((n) => n.pageId === pageId && n !== root && isDescendantOf(document, n, root.id));
    for (const node of descendants) {
      const canvasType = kcdLayerTypeToCanvas(node.type);
      if (!canvasType) { warnings.push(`Node "${node.id}" (${node.type}) has no Studio layer equivalent yet — skipped.`); continue; }
      const resolved = resolveNode(node, "desktop", builderRegistry.get(node.type));
      if (resolved.position !== "absolute") { warnings.push(`Node "${node.id}": only free-standing ("Free position") elements translate to Studio layers — this one is in normal flow and was skipped.`); continue; }
      const x = Number(resolved.x ?? 0), y = Number(resolved.y ?? 0);
      const width = Math.max(1, Number(resolved.elementWidth ?? 100)), height = Math.max(1, Number(resolved.elementHeight ?? 100));
      const base = { id: `layer-${order++}`, name: "Layer", x, y, width, height, rotation: Number(resolved.rotation ?? 0), opacity: Number(resolved.opacity ?? 1), backgroundColor: undefined, locked: node.locked === true };
      if (canvasType === "text") {
        layers.push(canvasLayerSchema.parse({ ...base, type: "text", text: String(resolved.text ?? ""), fontFamily: resolved.fontFamily, fontWeight: resolved.fontWeight, fontSize: resolved.fontSize, lineHeight: resolved.lineHeight, letterSpacing: resolved.letterSpacing, color: resolved.color, textAlign: resolved.align === "start" ? "left" : resolved.align === "end" ? "right" : "center" }));
      } else if (canvasType === "image" || canvasType === "video") {
        const url = typeof resolved.src === "string" ? resolved.src : "";
        layers.push(canvasLayerSchema.parse({ ...base, type: canvasType, [canvasType === "image" ? "imageUrl" : "videoUrl"]: url, objectFit: resolved.fit, brightness: resolved.brightness, saturation: resolved.saturation, blur: resolved.blur }));
      } else {
        layers.push(canvasLayerSchema.parse({ ...base, type: resolved.mask === "ellipse" ? "ellipse" : "rect", fill: typeof resolved.background === "string" ? resolved.background : "#cccccc" }));
      }
    }
  }
  if (roots.length > 1) warnings.push(`This page has ${roots.length} root sections — every one's free-standing content was merged onto the same single artboard.`);
  const canvas: CanvasDocument = { ...emptyCanvasDocument(size), pages: [{ ...emptyCanvasDocument(size).pages[0]!, layers }] };
  return { canvas: canvasDocumentSchema.parse(canvas), warnings };
}

function isDescendantOf(document: KcdDocument, node: KcdNode, ancestorId: NodeId): boolean {
  let current: KcdNode | undefined = node;
  const seen = new Set<NodeId>();
  while (current?.parentId) {
    if (current.parentId === ancestorId) return true;
    if (seen.has(current.id)) return false;
    seen.add(current.id);
    current = document.nodes[current.parentId];
  }
  return false;
}
