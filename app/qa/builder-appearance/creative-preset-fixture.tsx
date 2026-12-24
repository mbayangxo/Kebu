"use client";

import { useRef, useState } from "react";
import { applyCreativePresetOps, applyTransaction, createRegistry, defaultNativeMotion, defaultNativeParallax, expectFor, extractCreativePreset, PILOT_DEFINITIONS, type CreativePresetPayload, type KcdDocument, type NodeId, type Op } from "@/lib/creative-core";

const registry = createRegistry(PILOT_DEFINITIONS);
const pageId = "cccccccc-0000-4000-8000-000000000001" as unknown as KcdDocument["pages"][number]["id"];
const sourceId = "cccccccc-0000-4000-8000-000000000002" as NodeId;
const targetId = "cccccccc-0000-4000-8000-000000000003" as NodeId;

function fixtureDocument(): KcdDocument {
  return {
    schemaVersion: "kcd-1", id: "creative-preset-fixture", kind: "site", title: "Preset QA", tokens: {}, meta: {},
    pages: [{ id: pageId, slug: "home", title: "Home", orderKey: "V", deviceLayout: {}, layoutVersion: 1 }],
    nodes: {
      [sourceId]: { id: sourceId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "V", props: {}, overrides: {}, version: 1, motion: defaultNativeMotion, parallax: { ...defaultNativeParallax, ySpeed: 0.42 } },
      [targetId]: { id: targetId, type: "section", typeVersion: 1, pageId, parentId: null, orderKey: "W", props: {}, overrides: {}, version: 1 },
    },
  } as unknown as KcdDocument;
}

/** Real, network-free demonstration of item 12's core document-model mechanism: capture the
 * source element's real motion+parallax as a preset, then apply it to the (initially bare)
 * target element through the exact same op pipeline a manual edit would use. The saved-library
 * API (app/api/create/presets) needs a live database this sandbox does not have; this fixture
 * exercises the part that does not. */
export function CreativePresetFixture() {
  const [document, setDocument] = useState(fixtureDocument);
  const current = useRef(document);
  const [preset, setPreset] = useState<CreativePresetPayload | null>(null);
  const [status, setStatus] = useState("Not captured yet.");

  const capture = () => {
    const result = extractCreativePreset(document.nodes[sourceId], "QA preset");
    if (!result.ok) { setStatus(`Capture failed: ${result.error}`); return; }
    setPreset(result.preset);
    setStatus(`Captured: ${JSON.stringify(result.preset)}`);
  };

  const apply = () => {
    if (!preset) { setStatus("Capture a preset first."); return; }
    const applied = applyCreativePresetOps(document.nodes[targetId], preset);
    if (!applied.ok) { setStatus(`Apply failed: ${applied.error}`); return; }
    const ops: Op[] = applied.ops;
    const before = current.current;
    const result = applyTransaction(before, { txId: crypto.randomUUID(), origin: "user", label: "Apply preset", ops, expect: expectFor(before, ops) }, registry);
    if (!result.ok) { setStatus(`Transaction failed: ${result.error.message}`); return; }
    current.current = result.document;
    setDocument(result.document);
    setStatus("Applied to target.");
  };

  return (
    <section aria-label="Creative preset fixture" data-testid="creative-preset-fixture" className="space-y-2 text-xs">
      <p>Native creative-preset QA — synthetic data only, no network.</p>
      <p role="status">{status}</p>
      <button type="button" data-testid="preset-capture" className="rounded border p-1" onClick={capture}>Capture preset from source</button>
      <button type="button" data-testid="preset-apply" className="rounded border p-1" onClick={apply}>Apply preset to target</button>
      <p data-testid="preset-target-motion">Target motion: {JSON.stringify(document.nodes[targetId].motion ?? null)}</p>
      <p data-testid="preset-target-parallax">Target parallax: {JSON.stringify(document.nodes[targetId].parallax ?? null)}</p>
    </section>
  );
}
