"use client";

import { useRef, useState } from "react";
import { applyTransaction, createRegistry, expectFor, PILOT_DEFINITIONS, type KcdDocument, type Op, type PageTransition } from "@/lib/creative-core";
import { KcdPageTransitionControls } from "@/app/components/create/kcd/page-transition-controls";

const registry = createRegistry(PILOT_DEFINITIONS);
const pageId = "bbbbbbbb-0000-4000-8000-000000000001" as unknown as KcdDocument["pages"][number]["id"];

function fixtureDocument(): KcdDocument {
  return {
    schemaVersion: "kcd-1", id: "page-transition-fixture", kind: "site", title: "Page transition QA", tokens: {}, meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
    nodes: {},
  } as unknown as KcdDocument;
}

/** Real inspector/operation engine with a synthetic in-memory document, no persistence. */
export function PageTransitionFixture() {
  const [document, setDocument] = useState(fixtureDocument);
  const current = useRef(document);
  const [feedback, setFeedback] = useState("Synthetic in-memory edits; reload resets this fixture.");
  const submit = (label: string, pageTransition: PageTransition | null) => {
    const ops: Op[] = [{ op: "updatePage", pageId, pageTransition }];
    const before = current.current;
    const result = applyTransaction(before, { txId: crypto.randomUUID(), origin: "user", label, ops, expect: expectFor(before, ops) }, registry);
    if (!result.ok) { setFeedback(`Rejected: ${result.error.message}`); return; }
    current.current = result.document;
    setDocument(result.document);
    setFeedback(`Fixture edit applied in memory: ${label}.`);
  };
  return (
    <section aria-label="Page transition fixture" data-testid="page-transition-fixture" className="space-y-3">
      <p className="text-xs">Native page-transition QA — synthetic data only.</p>
      <p role="status" className="text-xs">{feedback}</p>
      <KcdPageTransitionControls page={document.pages[0]} submit={submit} />
      <p className="text-xs" data-testid="page-transition-current">Current: {JSON.stringify(document.pages[0].pageTransition ?? null)}</p>
    </section>
  );
}
