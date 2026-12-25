"use client";

/**
 * Real-browser QA fixture for acceptance test H1: "a portrait website with stationary
 * photography, cursor-following eyes and vertically animated buildings." Combines three native
 * capabilities that already exist independently — a plain element with no motion/parallax at
 * all (stationary), `cursorTrack` on two small nested images standing in for pupils (cursor-
 * following eyes, section C's generalized cursor tracking), and vertical scroll parallax on a
 * separate "buildings" image (already-real native parallax, reused rather than rebuilt) — in one
 * composed scene, so the acceptance test can be demonstrated end to end. Synthetic placeholder
 * imagery only: no real brand/photography is claimed here, named explicitly in the registry.
 * Renders through the actual native primitive renderer (`KcdPrimitiveSubtree`) and the actual
 * inspector (`KcdPrimitivePanel`), not a hand-rolled demo.
 */
import { useRef, useState } from "react";
import { applyTransaction, createRegistry, expectFor, PILOT_DEFINITIONS, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";
import { BuilderPanelScope } from "@/app/components/create/builder-appearance-provider";
import { KcdPrimitivePanel } from "@/app/components/create/kcd/primitive-panel";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";

const registry = createRegistry(PILOT_DEFINITIONS);

// Fixed ids — deterministic so server and client render identically (no hydration mismatch).
const pageId = "bbbbbbbb-0000-4000-8000-000000000001" as NodeId;
const portraitSection = "bbbbbbbb-0000-4000-8000-000000000002" as NodeId;
const portraitPhoto = "bbbbbbbb-0000-4000-8000-000000000003" as NodeId;
const leftEye = "bbbbbbbb-0000-4000-8000-000000000004" as NodeId;
const rightEye = "bbbbbbbb-0000-4000-8000-000000000005" as NodeId;
const buildingsSection = "bbbbbbbb-0000-4000-8000-000000000006" as NodeId;
const buildingsImage = "bbbbbbbb-0000-4000-8000-000000000007" as NodeId;

function fixtureDocument(): KcdDocument {
  const node = (id: NodeId, type: string, parentId: NodeId | null, orderKey: string, props: Record<string, unknown>, extra?: Record<string, unknown>) => ({
    id, type, typeVersion: 1, pageId, parentId, orderKey, props, overrides: {}, version: 1, ...extra,
  });
  return {
    schemaVersion: "kcd-1", id: "portrait-eyes-fixture", kind: "site", title: "Portrait + eyes + buildings QA", tokens: {}, meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
    nodes: Object.fromEntries([
      // Stationary photography: one big portrait image with NO motion, parallax or cursorTrack
      // field at all — it must never move, on scroll or on mouse move.
      node(portraitSection, "section", null, "a0", { minHeightVh: 100, background: "#141414", paddingY: "lg" }),
      node(portraitPhoto, "image", portraitSection, "a0", { src: "/favicon.png", position: "flow", elementWidth: 420, elementHeight: 560, fit: "cover" }),
      // Cursor-following eyes: two small nested images, each a separate instance of the new
      // cursorTrack capability, layered over the stationary photo — each is independently
      // configured (own maxOffsetPx/strength/reachPx), proving this is per-element, not a single
      // shared mouse-parallax effect.
      node(leftEye, "image", portraitSection, "a1", { src: "/favicon.png", position: "absolute", x: 150, y: 180, elementWidth: 36, elementHeight: 36, fit: "cover", radius: "full" }, {
        cursorTrack: { version: 1, enabled: true, maxOffsetPx: 8, strength: 0.9, reachPx: 350, reducedMotion: "static" },
      }),
      node(rightEye, "image", portraitSection, "a2", { src: "/favicon.png", position: "absolute", x: 240, y: 180, elementWidth: 36, elementHeight: 36, fit: "cover", radius: "full" }, {
        cursorTrack: { version: 1, enabled: true, maxOffsetPx: 8, strength: 0.9, reachPx: 350, reducedMotion: "static" },
      }),
      // Vertically animated buildings: reuses the already-real, already-shipped native vertical
      // parallax capability (section C) on a separate "skyline" image — a different mouse/scroll
      // input than the eyes', proving the two capabilities coexist without fighting each other.
      node(buildingsSection, "section", null, "a3", { minHeightVh: 100, background: "#0b1626", paddingY: "lg" }),
      node(buildingsImage, "image", buildingsSection, "a0", { src: "/may-design-draft/skyline.png", position: "flow", elementWidth: 320, elementHeight: 420, fit: "cover" }, {
        parallax: {
          version: 1, enabled: true, axis: "y", xSpeed: 0, ySpeed: 0.7, xDistancePx: 0, yDistancePx: 260, easing: "linear",
          pin: { enabled: false, startOffsetPx: 0, durationPx: 800, release: "snap" },
          input: { scroll: true, mouse: { enabled: false, strength: 0.3 }, touch: { enabled: false, strength: 0.3 } }, reducedMotion: "static",
        },
      }),
    ].map((n) => [n.id, n])),
  } as unknown as KcdDocument;
}

export function PortraitEyesFixture() {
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
    <section aria-label="Portrait, eyes and buildings acceptance fixture" data-testid="portrait-eyes-fixture" className="space-y-3">
      <p className="text-xs">H1 acceptance QA — stationary photography, cursor-following eyes, vertically animated buildings. Synthetic placeholder imagery only.</p>
      <p role="status" className="text-xs">{feedback}</p>
      <div data-testid="portrait-eyes-selector" className="flex flex-wrap gap-2 text-xs">
        {Object.values(document.nodes).filter((n) => n.type === "image").map((n) => (
          <button key={n.id} type="button" className="rounded border p-1" onClick={() => setSelectedId(n.id)}>{n.id === selectedId ? "• " : ""}Select {String(n.id).slice(0, 8)}</button>
        ))}
      </div>
      <div data-testid="portrait-eyes-inspector-device" className="flex gap-2 text-xs">
        {(["desktop", "tablet", "mobile"] as const).map((d) => <button key={d} type="button" className="rounded border p-1" onClick={() => setInspectorDevice(d)}>{d === inspectorDevice ? "• " : ""}{d === "mobile" ? "phone" : d} settings</button>)}
      </div>
      {selectedId ? <BuilderPanelScope><KcdPrimitivePanel document={document} pageId={document.pages[0].id} device={inspectorDevice} selectedId={selectedId} onSelect={setSelectedId} onSubmit={submit} /></BuilderPanelScope> : null}
      <div data-testid="portrait-eyes-scroll-area" style={{ position: "relative" }}>
        {Object.values(document.nodes).filter((n) => n.parentId === null).sort((a, b) => a.orderKey.localeCompare(b.orderKey)).map((root) => (
          <KcdPrimitiveSubtree key={root.id} document={document} rootId={root.id as NodeId} device="desktop" siteBase="" responsive />
        ))}
      </div>
    </section>
  );
}
