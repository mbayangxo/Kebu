"use client";

/**
 * Real-browser QA fixture for May Lècor's torn-paper biography-wipe scene — the owner's named
 * first acceptance test for native parallax, built with May's actual content (not synthetic
 * data). Renders through the real native primitive renderer (`KcdPrimitiveSubtree`) and the real
 * inspector (`KcdPrimitivePanel`), around two plain placeholder sections (a stand-in hero above,
 * a stand-in next-page section below) so the pin/scroll choreography is observable exactly the
 * way it would be on May's real page.
 */
import { useRef, useState } from "react";
import { applyTransaction, createRegistry, expectFor, PILOT_DEFINITIONS, type KcdDocument, type Op } from "@/lib/creative-core";
import { BuilderPanelScope } from "@/app/components/create/builder-appearance-provider";
import { KcdPrimitivePanel } from "@/app/components/create/kcd/primitive-panel";
import { KcdPrimitiveSubtree } from "@/app/components/create/kcd/primitive-subtree";
import { emptyDocument, idSource, node, PAGE_A, uuidFor } from "@/tests/creative-core/helpers";
import { buildMaylecorBiographyScene, maylecorBiographyIntroProps } from "@/lib/create/maylecor-biography-scene";

const registry = createRegistry(PILOT_DEFINITIONS);
const LEGACY_ROOT = uuidFor(1, 0x5a19) as import("@/lib/creative-core").NodeId;
const HERO_STANDIN = uuidFor(2, 0x5a19) as import("@/lib/creative-core").NodeId;
const NEXT_STANDIN = uuidFor(3, 0x5a19) as import("@/lib/creative-core").NodeId;

function fixtureDocument(): { document: KcdDocument; sceneRootId: string } {
  const { heading, body } = maylecorBiographyIntroProps();
  const doc = emptyDocument();
  doc.meta.documentSchemaVersion = "kcd-1";
  doc.nodes[HERO_STANDIN] = node({ id: HERO_STANDIN, type: "section", pageId: PAGE_A, orderKey: "A", props: { minHeightVh: 100, background: "#111111", paddingY: "lg" } });
  doc.nodes[LEGACY_ROOT] = node({ id: LEGACY_ROOT, type: "legacy-section:text", pageId: PAGE_A, orderKey: "B", props: { heading, body } });
  // A deterministic id source — this document is built once at SSR time and again at client
  // render time (useRef(fixtureDocument())); a real random newNodeId() would differ between the
  // two and cause a React hydration mismatch (same reason parallax-fixture.tsx hardcodes ids).
  const scene = buildMaylecorBiographyScene(doc, LEGACY_ROOT, idSource(0x5a20));
  const next: KcdDocument = { ...scene.document, nodes: { ...scene.document.nodes } };
  next.nodes[NEXT_STANDIN] = node({ id: NEXT_STANDIN, type: "section", pageId: PAGE_A, orderKey: "C", props: { minHeightVh: 100, background: "#1b2a1f", paddingY: "lg" } });
  return { document: next, sceneRootId: scene.rootId };
}

export function MaylecorBiographyFixture() {
  const initial = useRef(fixtureDocument());
  const [document, setDocument] = useState(initial.current.document);
  const current = useRef(document);
  const [selectedId, setSelectedId] = useState<string | null>(initial.current.sceneRootId);
  const [feedback, setFeedback] = useState("May's real About-intro text, converted and pinned via real Builder operations.");
  const submit = async (label: string, ops: Op[]) => {
    const before = current.current;
    const result = applyTransaction(before, { txId: crypto.randomUUID(), origin: "user", label, ops, expect: expectFor(before, ops) }, registry);
    if (!result.ok) throw new Error(result.error.message);
    current.current = result.document;
    setDocument(result.document);
    setFeedback(`Fixture edit applied in memory: ${label}.`);
  };
  return (
    <section aria-label="May Lècor biography-wipe fixture" data-testid="maylecor-biography-fixture" className="space-y-3">
      <p className="text-xs">May Lècor torn-paper biography-wipe — real content, real native parallax pin. Scroll the page below.</p>
      <p role="status" className="text-xs">{feedback}</p>
      <BuilderPanelScope>
        <KcdPrimitivePanel document={document} pageId={document.pages[0].id} device="desktop" selectedId={selectedId} onSelect={setSelectedId} onSubmit={submit} />
      </BuilderPanelScope>
      <div data-testid="maylecor-biography-scroll-area" style={{ position: "relative" }}>
        {Object.values(document.nodes).filter((n) => n.parentId === null).sort((a, b) => a.orderKey.localeCompare(b.orderKey)).map((root) => (
          <KcdPrimitiveSubtree key={root.id} document={document} rootId={root.id as import("@/lib/creative-core").NodeId} device="desktop" siteBase="" responsive />
        ))}
      </div>
    </section>
  );
}
