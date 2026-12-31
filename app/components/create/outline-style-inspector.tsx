"use client";
import { outlineStyleSchema, type OutlineStyle } from "@/lib/create/outline-style";

/**
 * Real decorative outline + shadow controls — follows the actual silhouette edge
 * (precision cutout alpha or text glyph coverage), never a bounding-box border.
 * Shared by the text inspector and the cutout/image inspector so both get the same
 * capability (inner/outer/center placement, multiple strokes, smoothing, shadow).
 */
export function OutlineStyleInspector({ value, onChange }: { value: OutlineStyle | undefined; onChange: (next: OutlineStyle) => void }) {
  const style = outlineStyleSchema.parse(value ?? {});
  const patch = (next: Partial<OutlineStyle>) => onChange({ ...style, ...next });
  return (
    <details className="rounded-lg border border-black/15 p-3">
      <summary className="cursor-pointer text-xs font-bold">Outline &amp; shadow</summary>
      <div className="mt-3 space-y-3 text-xs">
        <p>A decorative line drawn around the exact silhouette edge — never a substitute for a clean cutout.</p>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={style.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
          Show outline
        </label>
        {style.enabled ? (
          <>
            <label className="block">
              Color
              <input aria-label="Outline color" type="color" className="mt-1 block" value={style.color} onChange={(e) => patch({ color: e.target.value })} />
            </label>
            <label className="block">
              Width (px)
              <input aria-label="Outline width" type="number" min={0} max={24} className="mt-1 w-full rounded border p-2" value={style.width} onChange={(e) => patch({ width: Math.max(0, Math.min(24, Number(e.target.value))) })} />
            </label>
            <label className="block">
              Placement
              <select aria-label="Outline placement" className="mt-1 w-full rounded border p-2" value={style.placement} onChange={(e) => patch({ placement: e.target.value as OutlineStyle["placement"] })}>
                <option value="outside">Outside</option>
                <option value="inside">Inside</option>
                <option value="center">Center</option>
              </select>
            </label>
            <label className="block">
              Strokes
              <input aria-label="Number of strokes" type="number" min={1} max={3} className="mt-1 w-full rounded border p-2" value={style.strokeCount} onChange={(e) => patch({ strokeCount: Math.max(1, Math.min(3, Math.round(Number(e.target.value)))) })} />
            </label>
            {style.strokeCount > 1 ? (
              <label className="block">
                Stroke offset (px)
                <input aria-label="Stroke offset" type="number" min={0} max={12} className="mt-1 w-full rounded border p-2" value={style.strokeOffset} onChange={(e) => patch({ strokeOffset: Math.max(0, Math.min(12, Number(e.target.value))) })} />
              </label>
            ) : null}
            <label className="block">
              Stroke pattern
              <select aria-label="Outline stroke pattern" className="mt-1 w-full rounded border p-2" value={style.pattern} onChange={(e) => patch({ pattern: e.target.value as OutlineStyle["pattern"] })}>
                <option value="solid">Solid</option>
                <option value="zigzag">Zigzag</option>
              </select>
            </label>
            <label className="block">
              Contour smoothing
              <input aria-label="Contour smoothing" type="number" min={0} max={6} className="mt-1 w-full rounded border p-2" value={style.smoothing} onChange={(e) => patch({ smoothing: Math.max(0, Math.min(6, Number(e.target.value))) })} />
            </label>
            <div className="rounded border border-black/10 p-2">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={style.shadow.enabled} onChange={(e) => patch({ shadow: { ...style.shadow, enabled: e.target.checked } })} />
                Shadow
              </label>
              {style.shadow.enabled ? (
                <div className="mt-2 space-y-2">
                  <label className="block">
                    Shadow color
                    <input aria-label="Shadow color" type="color" className="mt-1 block" value={style.shadow.color} onChange={(e) => patch({ shadow: { ...style.shadow, color: e.target.value } })} />
                  </label>
                  {([["blur", "Blur", 0, 40], ["offsetX", "Offset X", -40, 40], ["offsetY", "Offset Y", -40, 40]] as const).map(([key, label, min, max]) => (
                    <label className="block" key={key}>
                      {label}
                      <input aria-label={`Shadow ${label}`} type="number" min={min} max={max} className="mt-1 w-full rounded border p-2" value={style.shadow[key]} onChange={(e) => patch({ shadow: { ...style.shadow, [key]: Math.max(min, Math.min(max, Number(e.target.value))) } })} />
                    </label>
                  ))}
                  <label className="block">
                    Opacity
                    <input aria-label="Shadow opacity" type="number" min={0} max={1} step={0.05} className="mt-1 w-full rounded border p-2" value={style.shadow.opacity} onChange={(e) => patch({ shadow: { ...style.shadow, opacity: Math.max(0, Math.min(1, Number(e.target.value))) } })} />
                  </label>
                </div>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </details>
  );
}
