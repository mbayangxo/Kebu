"use client";

/**
 * Real-browser QA fixture for May Lècor's "incoming copy panel" — the Behance opening's
 * title-exits-left / real-copy-enters-right beat, built on the now-decomposable
 * `legally-blonde-hero` legacy section (see lib/create/maylecor-hero-copy-panel.ts for the full
 * rationale: why the embedded nav/chrome/social-rail is recreated as real native primitives
 * rather than routed through site_chrome, and why the title's real exit-left default is
 * restated rather than silently lost). Renders through the real native primitive renderer
 * (KcdPrimitiveSubtree) and the real inspector (KcdPrimitivePanel), with a stand-in next-page
 * section below so the scroll choreography is observable in context.
 */
import { useRef, useState } from "react";
import { applyTransaction, createRegistry, expectFor, PILOT_DEFINITIONS, type KcdDocument, type Op } from "@/lib/creative-core";
import { BuilderPanelScope } from "@/app/components/create/builder-appearance-provider";
import { KcdPrimitivePanel } from "@/app/components/create/kcd/primitive-panel";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import { emptyDocument, idSource, node, PAGE_A, uuidFor } from "@/tests/creative-core/helpers";
import { buildMaylecorHeroCopyPanelScene } from "@/lib/create/maylecor-hero-copy-panel";
import { defaultMaylecorKsendrProps } from "@/lib/create/maylecor-ksendr-defaults";

const registry = createRegistry(PILOT_DEFINITIONS);
const LEGACY_ROOT = uuidFor(1, 0x4c0e) as import("@/lib/creative-core").NodeId;
const NEXT_STANDIN = uuidFor(2, 0x4c0e) as import("@/lib/creative-core").NodeId;

function fixtureDocument(): { document: KcdDocument; sceneRootId: string; titleLogoId: string } {
  const doc = emptyDocument();
  doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[LEGACY_ROOT] = node({ id: LEGACY_ROOT, type: "legally-blonde-hero" as unknown as "section", pageId: PAGE_A, orderKey: "A", props: defaultMaylecorKsendrProps() as unknown as Record<string, unknown> });
  doc.nodes[LEGACY_ROOT]!.type = "legacy-section:legally-blonde-hero";
  // Deterministic id source — built at both SSR and client render time; see
  // maylecor-biography-fixture.tsx's identical comment for why this must be deterministic.
  const scene = buildMaylecorHeroCopyPanelScene(doc, LEGACY_ROOT, idSource(0x4c10));
  const next: KcdDocument = { ...scene.document, nodes: { ...scene.document.nodes } };
  next.nodes[NEXT_STANDIN] = node({ id: NEXT_STANDIN, type: "section", pageId: PAGE_A, orderKey: "B", props: { minHeightVh: 100, background: "#1b2a1f", paddingY: "lg" } });
  return { document: next, sceneRootId: scene.rootId, titleLogoId: scene.titleLogoId };
}

export function MaylecorHeroCopyPanelFixture() {
  const initial = useRef(fixtureDocument());
  const [document, setDocument] = useState(initial.current.document);
  const current = useRef(document);
  const [selectedId, setSelectedId] = useState<string | null>(initial.current.titleLogoId);
  const [feedback, setFeedback] = useState("May's real hero, converted and recomposed: real nav, real social icons, real title exit, real incoming copy.");
  const submit = async (label: string, ops: Op[]) => {
    const before = current.current;
    const result = applyTransaction(before, { txId: crypto.randomUUID(), origin: "user", label, ops, expect: expectFor(before, ops) }, registry);
    if (!result.ok) throw new Error(result.error.message);
    current.current = result.document;
    setDocument(result.document);
    setFeedback(`Fixture edit applied in memory: ${label}.`);
  };
  return (
    <section aria-label="May Lècor incoming copy panel fixture" data-testid="maylecor-hero-copy-panel-fixture" className="space-y-3">
      <p className="text-xs">May Lècor — the real decomposed hero with the incoming copy panel. Scroll the page below.</p>
      <p role="status" className="text-xs">{feedback}</p>
      <BuilderPanelScope>
        <KcdPrimitivePanel document={document} pageId={document.pages[0].id} device="desktop" selectedId={selectedId} onSelect={setSelectedId} onSubmit={submit} />
      </BuilderPanelScope>
      <div data-testid="maylecor-hero-copy-panel-scroll-area" style={{ position: "relative" }}>
        {Object.values(document.nodes).filter((n) => n.parentId === null).sort((a, b) => a.orderKey.localeCompare(b.orderKey)).map((root) => (
          <KcdPrimitiveSubtree key={root.id} document={document} rootId={root.id as import("@/lib/creative-core").NodeId} device="desktop" siteBase="" responsive />
        ))}
      </div>
    </section>
  );
}
