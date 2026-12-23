"use client";

/**
 * Real-browser QA fixture for native parallax: three independently configured layers on one
 * scrollable page — modeled on the owner's May Lècor acceptance shape (vertically moving
 * background, independently animated middle cutout, completely stationary foreground portrait)
 * — plus a mouse-only layer and a pinned section. Renders through the actual native primitive
 * renderer (`KcdPrimitiveSubtree`) and the actual inspector (`KcdPrimitivePanel`), not a
 * hand-rolled demo, so a Playwright test exercising this page is exercising the real engine.
 */
import { useRef, useState } from "react";
import { applyTransaction, createRegistry, expectFor, PILOT_DEFINITIONS, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";
import { BuilderPanelScope } from "@/app/components/create/builder-appearance-provider";
import { KcdPrimitivePanel } from "@/app/components/create/kcd/primitive-panel";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";

const registry = createRegistry(PILOT_DEFINITIONS);

// Fixed ids — deterministic so server and client render identically (no hydration mismatch
// from a fresh crypto.randomUUID() per environment).
const pageId = "aaaaaaaa-0000-4000-8000-000000000001" as NodeId;
const bgSection = "aaaaaaaa-0000-4000-8000-000000000002" as NodeId, bgImage = "aaaaaaaa-0000-4000-8000-000000000003" as NodeId;
const midSection = "aaaaaaaa-0000-4000-8000-000000000004" as NodeId, midImage = "aaaaaaaa-0000-4000-8000-000000000005" as NodeId;
const fgSection = "aaaaaaaa-0000-4000-8000-000000000006" as NodeId, fgImage = "aaaaaaaa-0000-4000-8000-000000000007" as NodeId;
const mouseSection = "aaaaaaaa-0000-4000-8000-000000000008" as NodeId, mouseImage = "aaaaaaaa-0000-4000-8000-000000000009" as NodeId;
const pinSection = "aaaaaaaa-0000-4000-8000-00000000000a" as NodeId;

function fixtureDocument(): KcdDocument {
  const node = (id: NodeId, type: string, parentId: NodeId | null, orderKey: string, props: Record<string, unknown>, parallax?: unknown) => ({
    id, type, typeVersion: 1, pageId, parentId, orderKey, props, overrides: {}, version: 1,
    ...(parallax !== undefined ? { parallax } : {}),
  });
  return {
    schemaVersion: "kcd-1", id: "parallax-fixture", kind: "site", title: "Parallax QA", tokens: {}, meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "a0", deviceLayout: {}, layoutVersion: 1 }],
    nodes: Object.fromEntries([
      node(bgSection, "section", null, "a0", { minHeightVh: 100, background: "#0b1626", paddingY: "lg" }),
      node(bgImage, "image", bgSection, "a0", { src: "", position: "flow", elementWidth: 320, elementHeight: 320 }, {
        version: 1, enabled: true, axis: "y", xSpeed: 0, ySpeed: 0.6, xDistancePx: 200, yDistancePx: 260, easing: "linear",
        pin: { enabled: false, startOffsetPx: 0, durationPx: 800, release: "snap" },
        input: { scroll: true, mouse: { enabled: false, strength: 0.3 }, touch: { enabled: false, strength: 0.3 } }, reducedMotion: "static",
      }),
      node(midSection, "section", null, "a1", { minHeightVh: 100, background: "#21331f", paddingY: "lg" }),
      node(midImage, "image", midSection, "a0", { src: "", position: "flow", elementWidth: 320, elementHeight: 320 }, {
        version: 1, enabled: true, axis: "both", xSpeed: -0.5, ySpeed: 0.8, xDistancePx: 180, yDistancePx: 220, easing: "smooth",
        pin: { enabled: false, startOffsetPx: 0, durationPx: 800, release: "snap" },
        input: { scroll: true, mouse: { enabled: false, strength: 0.3 }, touch: { enabled: false, strength: 0.3 } }, reducedMotion: "static",
      }),
      node(fgSection, "section", null, "a2", { minHeightVh: 100, background: "#332a1f", paddingY: "lg" }),
      node(fgImage, "image", fgSection, "a0", { src: "", position: "flow", elementWidth: 320, elementHeight: 320 }), // no parallax at all: must stay stationary
      node(mouseSection, "section", null, "a3", { minHeightVh: 100, background: "#241a33", paddingY: "lg" }),
      node(mouseImage, "image", mouseSection, "a0", { src: "", position: "flow", elementWidth: 320, elementHeight: 320 }, {
        version: 1, enabled: true, axis: "both", xSpeed: 0, ySpeed: 0, xDistancePx: 120, yDistancePx: 120, easing: "linear",
        pin: { enabled: false, startOffsetPx: 0, durationPx: 800, release: "snap" },
        input: { scroll: false, mouse: { enabled: true, strength: 0.8 }, touch: { enabled: true, strength: 0.8 } }, reducedMotion: "disable",
      }),
      node(pinSection, "section", null, "a4", { minHeightVh: 40, background: "#402020", paddingY: "lg" }, {
        version: 1, enabled: true, axis: "y", xSpeed: 0, ySpeed: 0, xDistancePx: 0, yDistancePx: 0, easing: "linear",
        pin: { enabled: true, startOffsetPx: 0, durationPx: 1200, release: "snap" },
        input: { scroll: true, mouse: { enabled: false, strength: 0.3 }, touch: { enabled: false, strength: 0.3 } }, reducedMotion: "static",
      }),
    ].map((n) => [n.id, n])),
  } as unknown as KcdDocument;
}

export function ParallaxFixture() {
  const [document, setDocument] = useState(fixtureDocument);
  const current = useRef(document);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [inspectorDevice, setInspectorDevice] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [feedback, setFeedback] = useState("Synthetic in-memory edits; reload resets this fixture.");
  const submit = async (label: string, ops: Op[]) => {
    const before = current.current;
    const result = applyTransaction(before, { txId: crypto.randomUUID(), origin: "user", label, ops, expect: expectFor(before, ops) }, registry);
    if (!result.ok) throw new Error(result.error.message);
    current.current = result.document;
    setDocument(result.document);
    setFeedback(`Fixture edit applied in memory: ${label}.`);
  };
  return (
    <section aria-label="Parallax appearance fixture" data-testid="parallax-fixture" className="space-y-3">
      <p className="text-xs">Native parallax QA — synthetic data only. Scroll the page below, or move the mouse over it.</p>
      <p role="status" className="text-xs">{feedback}</p>
      <div data-testid="parallax-selector" className="flex flex-wrap gap-2 text-xs">
        {Object.values(document.nodes).filter((n) => n.type === "image").map((n) => (
          <button key={n.id} type="button" className="rounded border p-1" onClick={() => setSelectedId(n.id)}>{n.id === selectedId ? "• " : ""}Select {String(n.id).slice(0, 8)}</button>
        ))}
      </div>
      <div data-testid="parallax-inspector-device" className="flex gap-2 text-xs">
        {(["desktop", "tablet", "mobile"] as const).map((d) => <button key={d} type="button" className="rounded border p-1" onClick={() => setInspectorDevice(d)}>{d === inspectorDevice ? "• " : ""}{d === "mobile" ? "phone" : d} settings</button>)}
      </div>
      {selectedId ? <BuilderPanelScope><KcdPrimitivePanel document={document} pageId={document.pages[0].id} device={inspectorDevice} selectedId={selectedId} onSelect={setSelectedId} onSubmit={submit} /></BuilderPanelScope> : null}
      <div data-testid="parallax-scroll-area" style={{ position: "relative" }}>
        {Object.values(document.nodes).filter((n) => n.parentId === null).sort((a, b) => a.orderKey.localeCompare(b.orderKey)).map((root) => (
          <KcdPrimitiveSubtree key={root.id} document={document} rootId={root.id as NodeId} device="desktop" siteBase="" responsive />
        ))}
      </div>
    </section>
  );
}
