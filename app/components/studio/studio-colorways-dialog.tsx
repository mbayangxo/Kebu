"use client";

import { CutoutStudio } from "@/app/components/create/cutout-studio";
import { buildStudioCutoutUpload } from "@/lib/studio/cutout-upload";
import { useState, useMemo } from "react";
import { garmentCutout, appendColorwayPages, generateColorwayPages, type ColorwaySwatch } from "@/lib/studio/colorways";
import type { CanvasDocument, CanvasPage } from "@/lib/studio/canvas-document";

const STARTER_SWATCHES: ColorwaySwatch[] = [
  { name: "Variant 1", color: "#1B4332" },
  { name: "Variant 2", color: "#C2A878" },
];

/**
 * Product & Fashion Studio (roadmap §7) — colorways: generate one new page per color variant
 * of the currently selected layer(s), appended to this same design. Computed client-side with
 * the same pure, tested functions the server route uses, and applied through the editor's own
 * existing save path (`onApply`) — the same pattern `StudioResizeDialog` already uses, not a
 * second, parallel save mechanism.
 */
export function StudioColorwaysDialog({
  designId, resolveMediaUrl,
  document: doc,
  page,
  selectedLayerIds,
  onApply,
  onClose,
}: {
  designId: string;
  resolveMediaUrl: (url:string) => string;
  document: CanvasDocument;
  page: CanvasPage;
  selectedLayerIds: string[];
  onApply: (next: CanvasDocument, cutoutPageId?: string) => void;
  onClose: () => void;
}) {
  const [swatches, setSwatches] = useState<ColorwaySwatch[]>(STARTER_SWATCHES);
  const [notice, setNotice] = useState("");
  const hasSelection = selectedLayerIds.length > 0;

  const upload = useMemo(() => buildStudioCutoutUpload(designId), [designId]);
  const [target,setTarget] = useState<{page:string; layer:string; src:string}>();
  const image = selectedLayerIds.length === 1
    ? page.layers.find(l => l.id === selectedLayerIds[0] && l.type === "image" && !l.locked) : undefined;
  const prior = image?.id === target?.layer ? image?.editableCutout : undefined;
  const savedSelection = prior && prior.output === target?.src ? prior : undefined;
  const original = savedSelection?.original ?? target?.src;
  if (target && original) return <CutoutStudio singleOutput upload={upload}
    src={resolveMediaUrl(original)}
    layerSource={/^https?:\/\//i.test(original) ? original : undefined}
    savedSelection={savedSelection}
    onClose={() => setTarget(undefined)}
    onSaved={(url, selection) => {
      setTarget(undefined);
      const next = garmentCutout(doc,target.page,target.layer,target.src,url,selection);
      if (!next) {
        setNotice("The image changed or the design is full. Your cutout is in Studio uploads.");
        return;
      }
      onApply(next, next.pages.find(p => !doc.pages.some(original => original.id === p.id))?.id);
      onClose();
    }} />;

  function updateSwatch(i: number, patch: Partial<ColorwaySwatch>) {
    setSwatches((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  function apply() {
    if (!hasSelection) {
      setNotice("Select at least one layer on the canvas first.");
      return;
    }
    const valid = swatches.filter((s) => s.name.trim() && s.color.trim());
    if (!valid.length) {
      setNotice("Name at least one color swatch.");
      return;
    }
    const newPages = generateColorwayPages(page, selectedLayerIds, valid);
    const { doc: next, appended } = appendColorwayPages(doc, newPages);
    onApply(next);
    if (appended < valid.length) {
      setNotice(`Added ${appended} of ${valid.length} — this design is at its 20-page limit.`);
      return;
    }
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-white p-5 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-orange-600">Colorways</p>
            <p className="text-sm opacity-70 mt-1">
              {hasSelection
                ? `Recolors ${selectedLayerIds.length} selected layer${selectedLayerIds.length === 1 ? "" : "s"} into a new page per swatch.`
                : "Select one or more layers on the canvas, then choose colors below."}
            </p>
          </div>
          <button type="button" className="text-sm underline opacity-60" onClick={onClose}>
            Close
          </button>
        </div>

        {image?.imageUrl && <button type="button" disabled={doc.pages.length >= 20}
          onClick={() => setTarget({page:page.id,layer:image.id,src:image.imageUrl!})}
          className="rounded-lg bg-stone-900 px-3 py-2 text-sm text-white disabled:opacity-50">
          {doc.pages.length >= 20 ? "Free a page to make a cutout" : "Isolate garment or product on a new page"}
        </button>}
        <div className="space-y-2">
          {swatches.map((s, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="color"
                aria-label={`Swatch ${i + 1} color`}
                value={/^#[0-9a-fA-F]{6}$/.test(s.color) ? s.color : "#000000"}
                onChange={(e) => updateSwatch(i, { color: e.target.value })}
                className="h-9 w-9 shrink-0 rounded border border-black/10"
              />
              <input
                aria-label={`Swatch ${i + 1} name`}
                value={s.name}
                maxLength={40}
                onChange={(e) => updateSwatch(i, { name: e.target.value })}
                className="flex-1 rounded-lg border border-black/10 px-2 py-1.5 text-sm"
              />
              <button
                type="button"
                aria-label="Remove swatch"
                className="text-xs opacity-50 hover:opacity-100"
                onClick={() => setSwatches((prev) => prev.filter((_, idx) => idx !== i))}
              >
                ✕
              </button>
            </div>
          ))}
          {swatches.length < 12 ? (
            <button
              type="button"
              className="text-xs font-semibold underline"
              onClick={() => setSwatches((prev) => [...prev, { name: `Variant ${prev.length + 1}`, color: "#000000" }])}
            >
              + Add swatch
            </button>
          ) : null}
        </div>

        {notice ? <p className="text-xs text-orange-700">{notice}</p> : null}

        <button
          type="button"
          className="w-full rounded-full px-4 py-2 text-xs font-bold text-white"
          style={{ background: "#0F0D33" }}
          onClick={apply}
        >
          Generate colorway pages
        </button>
      </div>
    </div>
  );
}
