"use client";

import { useEffect, useRef, useState } from "react";
import type { CanvasLayer } from "@/lib/studio/canvas-document";
import { isKebuCodePreviewMessage, makeRunnablePreview } from "@/lib/kebu-code/preview";

type PreviewLogEntry = { level: "error" | "warn" | "log"; message: string };

/**
 * Inspector-panel view for a selected `"embed"` canvas layer. This is the
 * real integration point named by the brief: the embed renders Kebu Code's
 * actual saved source, in the same browser-sandboxed iframe Kebu Code's own
 * workspace uses (`sandbox="allow-scripts"`, no same-origin/top-navigation/
 * forms/popups) — not a screenshot or a re-implementation.
 *
 * It is read-only here on purpose: the layer holds `embedSnapshot`, a
 * point-in-time copy of the project's files captured when it was embedded.
 * Editing the embedded project's own source happens in Kebu Code itself;
 * this inspector can only re-pull a fresh snapshot (via `onResync`), never
 * write back into Kebu Code. The canvas itself never renders this iframe —
 * only this panel does, once the layer is selected — so panning, zooming and
 * dragging many layers never has to keep N embedded apps alive at once.
 */
export function StudioCodeEmbedInspector({
  layer,
  readOnly,
  onResync,
}: {
  layer: CanvasLayer;
  readOnly?: boolean;
  onResync?: () => void;
}) {
  const [preview, setPreview] = useState("");
  const [log, setLog] = useState<PreviewLogEntry[]>([]);
  const [ready, setReady] = useState<null | { errorCount: number }>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);

  // A stale preview from a previously selected/re-synced embed is cleared as
  // soon as render sees a different layer or revision — not in an effect
  // that would run an extra render cycle after the switch is already visible.
  const identity = `${layer.id}:${layer.embedRevision ?? ""}`;
  const [previewIdentity, setPreviewIdentity] = useState(identity);
  if (previewIdentity !== identity) {
    setPreviewIdentity(identity);
    setPreview("");
    setLog([]);
    setReady(null);
  }

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const data = event.data as unknown;
      if (!isKebuCodePreviewMessage(data)) return;
      if (data.type === "ready") { setReady({ errorCount: data.errorCount }); return; }
      setLog(current => [...current, data.type === "error" ? { level: "error" as const, message: data.message } : { level: data.level, message: data.message }].slice(-50));
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  if (!layer.embedSnapshot) {
    return <p className="text-[10px] text-white/50">This embed has no saved source to preview.</p>;
  }

  return (
    <div className="space-y-2">
      <p className="text-[9px] text-white/40">Snapshot from rev {layer.embedRevision ?? "?"} of &ldquo;{layer.embedProjectTitle || "Untitled"}&rdquo;. This copy won&rsquo;t change on its own — the project may have moved on since.</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded-lg px-3 py-1.5 text-[10px] font-bold text-white"
          style={{ background: "#0F0D33" }}
          onClick={() => { setLog([]); setReady(null); setPreview(makeRunnablePreview(layer.embedSnapshot!)); }}
        >
          Run preview
        </button>
        {!readOnly && onResync ? (
          <button type="button" className="rounded-lg border border-white/10 px-3 py-1.5 text-[10px] font-semibold text-white/70" onClick={onResync}>
            Re-embed latest save
          </button>
        ) : null}
      </div>
      {preview ? (
        <iframe
          ref={frameRef}
          className="h-40 w-full rounded-lg border border-white/10 bg-white"
          sandbox="allow-scripts"
          title="Embedded Kebu Code preview"
          srcDoc={preview}
        />
      ) : null}
      {preview ? (
        <div className="rounded-lg border border-white/10 bg-black/30 p-2 text-[9px] text-white/60">
          <p>{ready === null ? "Loading…" : ready.errorCount === 0 ? "Loaded with no runtime errors." : `Loaded with ${ready.errorCount} runtime error${ready.errorCount === 1 ? "" : "s"}.`}</p>
          {log.length > 0 ? (
            <ul className="mt-1 space-y-0.5">
              {log.map((entry, index) => (
                <li key={index} style={{ color: entry.level === "error" ? "#FF8A80" : undefined }}>{entry.message}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
