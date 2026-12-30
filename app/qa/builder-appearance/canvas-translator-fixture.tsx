"use client";

/**
 * Real-browser QA fixture for the KcdDocument <-> CanvasDocument translator (item 14's
 * recommended intermediate step): builds a real Studio CanvasDocument, runs the real
 * `kcdFromCanvasDocument()` once at mount, and renders its real output through the real
 * `KcdPrimitiveSubtree` renderer — so a Playwright test against this page proves the whole
 * pipeline actually paints what the unit tests assert about the data, not just that the schema
 * accepts it.
 */
import { useMemo } from "react";
import type { NodeId } from "@/lib/creative-core";
import { kcdFromCanvasDocument } from "@/lib/create/kcd-canvas-translator";
import { canvasLayerSchema, emptyCanvasDocument } from "@/lib/studio/canvas-document";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";

function studioCanvas() {
  const canvas = emptyCanvasDocument({ width: 600, height: 300 });
  canvas.pages[0]!.layers = [
    canvasLayerSchema.parse({ id: "headline", type: "text", x: 40, y: 40, width: 400, height: 60, text: "From Studio to Builder", fontSize: 32, color: "#ffffff", textAlign: "left" }),
    canvasLayerSchema.parse({ id: "swatch", type: "rect", x: 40, y: 140, width: 120, height: 60, fill: "#ff5500" }),
    canvasLayerSchema.parse({ id: "dot", type: "ellipse", x: 200, y: 140, width: 60, height: 60, fill: "#00aaff" }),
  ];
  return canvas;
}

export function CanvasTranslatorFixture() {
  // Real conversion, real output, computed once; a deterministic createId (not the default
  // random one) so this renders identically on the server and the client — the same hydration-
  // mismatch class of bug the decomposition fixture earlier in this file hit and fixed.
  const document = useMemo(() => {
    let n = 0;
    const createId = () => (`cafebabe-0000-4000-8000-${String(10 + ++n).padStart(12, "0")}`) as unknown as NodeId;
    const { document: kcd } = kcdFromCanvasDocument(studioCanvas(), { id: "canvas-translator-fixture", title: "Canvas translator QA", createId });
    return kcd;
  }, []);
  const rootId = Object.values(document.nodes).find((n) => n.parentId === null)!.id as NodeId;
  return (
    <section aria-label="Canvas translator fixture" data-testid="canvas-translator-fixture">
      <p className="text-xs">Real kcdFromCanvasDocument() output, rendered through the real native renderer — synthetic data only.</p>
      <div style={{ position: "relative" }}>
        <KcdPrimitiveSubtree document={document} rootId={rootId} device="desktop" siteBase="" responsive />
      </div>
    </section>
  );
}
