"use client";
import { duotoneStyleSchema, type DuotoneStyle } from "@/lib/create/duotone-style";

/**
 * Real two-color photo-grading controls for a cutout image — the Behance reference's duotone
 * collage look (docs/KEBU_DEFERRED_ITEMS_LEDGER.md D72/D74/D80/D81, Stage A item 4). Image-only;
 * not offered for a `kind:"text"` extraCutout.
 */
export function DuotoneStyleInspector({ value, onChange }: { value: DuotoneStyle | undefined; onChange: (next: DuotoneStyle) => void }) {
  const style = duotoneStyleSchema.parse(value ?? {});
  const patch = (next: Partial<DuotoneStyle>) => onChange({ ...style, ...next });
  return (
    <details className="rounded-lg border border-black/15 p-3">
      <summary className="cursor-pointer text-xs font-bold">Duotone grading</summary>
      <div className="mt-3 space-y-3 text-xs">
        <p>Maps this photo to two colors — optional, and never forced on.</p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={style.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
          Apply duotone
        </label>
        {style.enabled ? (
          <>
            <label className="block">
              Shadow color
              <input aria-label="Duotone shadow color" type="color" className="mt-1 block" value={style.shadowColor} onChange={(e) => patch({ shadowColor: e.target.value })} />
            </label>
            <label className="block">
              Highlight color
              <input aria-label="Duotone highlight color" type="color" className="mt-1 block" value={style.highlightColor} onChange={(e) => patch({ highlightColor: e.target.value })} />
            </label>
            <label className="block">
              Intensity
              <input aria-label="Duotone intensity" type="number" min={0} max={100} className="mt-1 w-full rounded border p-2" value={style.intensity} onChange={(e) => patch({ intensity: Math.max(0, Math.min(100, Number(e.target.value))) })} />
            </label>
          </>
        ) : null}
      </div>
    </details>
  );
}
