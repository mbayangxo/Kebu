"use client";

import { useState } from "react";
import { canonicalStringify } from "@/lib/creative-core";
import { getPage, patchLayerInPage, type CanvasDocument } from "@/lib/studio/canvas-document";

/**
 * Yande's first conversational-mutation slice: a small, floating box that
 * appears only when exactly one layer is selected, letting the person
 * type a plain-language instruction ("make this bigger and orange")
 * instead of hunting through sliders. Deliberately narrow: the server
 * route can only return text/fontSize/color/fill/opacity/rotation/
 * textAlign, never a position, size, or media swap — see
 * lib/yande/canvas-edit.ts. The resulting patch is applied through the
 * exact same patchLayerInPage() → onChange() commit path every other
 * edit in this editor already uses, so undo/save work unchanged.
 */
export function StudioYandeEdit({
  document,
  activePageId,
  selectedLayerIds,
  onChange,
  canEdit,
}: {
  document: CanvasDocument;
  activePageId: string;
  selectedLayerIds: string[];
  onChange: (next: CanvasDocument) => void;
  canEdit: boolean;
}) {
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (!canEdit || selectedLayerIds.length !== 1) return null;
  const page = getPage(document, activePageId);
  const layer = page.layers.find((l) => l.id === selectedLayerIds[0]);
  if (!layer) return null;

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    const text = instruction.trim();
    if (!text || busy || !layer) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch("/api/studio/canvas-edit-suggestion", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        // The full real layer, not just the narrow subset Yande may change —
        // the server merges a proposed patch into it and re-validates the
        // WHOLE object against the real canvasLayerSchema before it is ever
        // returned (lib/yande/creative-tools.ts; see
        // docs/KEBU_YANDE_CREATIVE_TOOL_ACCESS_AUDIT.md §1 for the asymmetry
        // this closes). The prompt Yande actually sees still only names the
        // small, bounded set of fields it may change.
        body: JSON.stringify({ instruction: text, layer }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.layer) {
        setNote(typeof data.error === "string" ? data.error : "Couldn't suggest that edit.");
        return;
      }
      // This is a no-op check, not a second validation — the server already
      // merged and re-validated the suggestion.
      if (canonicalStringify(data.layer) === canonicalStringify(layer)) {
        setNote("Yande wasn't sure what to change — try being more specific.");
        return;
      }
      onChange(patchLayerInPage(document, page.id, layer.id, data.layer));
      setNote("Applied — undo if it's not what you meant.");
      setInstruction("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{ position: "fixed", bottom: 16, left: "50%", transform: "translateX(-50%)", zIndex: 2147483000 }}
      className="w-[min(420px,calc(100vw-32px))]"
    >
      <form
        onSubmit={(e) => void ask(e)}
        className="flex items-center gap-2 rounded-full border border-white/10 bg-[#171719] px-3 py-2 shadow-2xl"
      >
        <input
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder={`Ask Yande to edit "${layer.name}"…`}
          disabled={busy}
          maxLength={300}
          className="min-w-0 flex-1 bg-transparent text-[12px] text-white placeholder:text-white/40 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !instruction.trim()}
          className="shrink-0 rounded-full bg-[#FF6A00] px-3 py-1.5 text-[11px] font-semibold text-black disabled:opacity-50"
        >
          {busy ? "…" : "Ask"}
        </button>
      </form>
      {note && (
        <p role="status" className="mt-1 text-center text-[11px] text-white/70">
          {note}
        </p>
      )}
    </div>
  );
}
