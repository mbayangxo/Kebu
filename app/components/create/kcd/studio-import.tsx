"use client";

import { useState } from "react";
import { keyBetween, type KcdDocument, type Op, type PageId } from "@/lib/creative-core";
import type { KcdFromCanvasResult } from "@/lib/create/kcd-canvas-translator";

type Design = { id: string; title: string; business_id: string | null; accessRole: string };

export function studioPageInsertion(target: KcdDocument, pageId: PageId, source: KcdDocument, sourceId: string): Op {
  const last = Object.values(target.nodes)
    .filter(node => node.pageId === pageId && node.parentId === null)
    .map(node => node.orderKey).sort().at(-1) ?? null;
  const nodes = Object.values(source.nodes).filter(node => node.pageId === sourceId);
  const root = nodes.find(node => node.parentId === null);
  if (!root || nodes.length < 2) throw new Error("This page has no supported layers to import.");
  return { op: "insertSubtree", nodes: [root, ...nodes.filter(node => node !== root)].map(node => {
    const { version, ...copy } = node;
    void version;
    return { ...copy, pageId, orderKey: node === root ? keyBetween(last, null) : node.orderKey };
  }) };
}

export function StudioImport({ target, pageId, businessId, submit }: {
  target: KcdDocument;
  pageId: PageId;
  businessId: string | null;
  submit: (label: string, operations: Op[]) => Promise<unknown>;
}) {
  const [designs, setDesigns] = useState<Design[]>([]);
  const [preview, setPreview] = useState<KcdFromCanvasResult>();
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try { await task(); }
    catch (e) { setNotice(e instanceof Error ? e.message : "Import failed. Try again."); }
    finally { setBusy(false); }
  }

  async function browse() {
    setDesigns([]);
    setPreview(undefined);
    const response = await fetch("/api/create/designs", { cache: "no-store" });
    if (!response.ok) throw new Error("Could not open Studio. Check your workspace and try again.");
    const { designs }: { designs: Design[] } = await response.json();
    const owned = designs.filter(item => item.accessRole === "owner" && item.business_id === businessId);
    setDesigns(owned);
    if (!owned.length) setNotice("No designs you own in this workspace. Check your active workspace.");
  }

  async function review(id: string) {
    setPreview(undefined);
    const response = await fetch("/api/create/designs/" + encodeURIComponent(id), { cache: "no-store" });
    if (!response.ok) throw new Error("This design is unavailable. Refresh the list.");
    const { design, userId } = await response.json();
    if (!userId || design.owner_id !== userId || design.business_id !== businessId || design.id !== id)
      throw new Error("Choose your own design from the same workspace.");
    const { kcdFromCanvasDocument } = await import("@/lib/create/kcd-canvas-translator");
    const result = kcdFromCanvasDocument(design.canvas);
    setSource(result.document.pages[0]?.id ?? "");
    setPreview(result);
  }

  return <fieldset disabled={busy} className="grid gap-2 text-xs">
    <button type="button" onClick={() => void run(browse)}>Import from Studio</button>
    {designs.map(d => <button key={d.id} type="button" onClick={() => void run(() => review(d.id))}>Review {d.title}</button>)}
    {preview && <>
      <label>Studio page
        <select value={source} onChange={e => setSource(e.target.value)}>
          {preview.document.pages.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </label>
      <p>Append an editable section. This copy won’t sync with Studio. Check media permissions before publishing.</p>
      {preview.warnings.length > 0 && <details open><summary>Conversion warnings for this design</summary>
        <ul>{preview.warnings.map((message, i) => <li key={i}>{message}</li>)}</ul></details>}
      <button type="button" onClick={() => void run(async () => {
        const op = studioPageInsertion(target, pageId, preview.document, source);
        await submit("Import Studio page", [op]);
        setPreview(undefined);
        setDesigns([]);
        setNotice("Studio section added.");
      })}>Add page as section</button>
    </>}
    {notice && <p role="status">{notice}</p>}
  </fieldset>;
}
