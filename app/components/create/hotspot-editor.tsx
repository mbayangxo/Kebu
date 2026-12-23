"use client";
import { hotspotsSchema, type Hotspot } from "@/lib/create/model-camera";

const AXES = [["x", "Left ↔ right"], ["y", "Down ↕ up"], ["z", "Back ↔ front"]] as const;

/** Edits model-space hotspots for a glTF scene. Positions are in the model's unit sphere. */
export function HotspotEditor({ hotspots = [], save }: { hotspots?: Hotspot[]; save: (next: Hotspot[]) => void }) {
  const commit = (next: Hotspot[]) => { if (hotspotsSchema.safeParse(next).success) save(next); };
  const change = (i: number, patch: Partial<Hotspot>) => commit(hotspots.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  return (
    <fieldset className="my-2 rounded-lg border p-2 text-xs">
      <legend className="px-1 font-semibold">Hotspots · {hotspots.length}/12</legend>
      <p className="mb-2 opacity-70">Numbered points visitors can open on GLB/glTF models. Drag the model in the preview to check placement.</p>
      {hotspots.map((h, i) => (
        <div key={i} className="mb-2 rounded border p-2">
          <label className="block">Label {i + 1}
            <input className="block w-full rounded border p-1.5" maxLength={60} value={h.label} onChange={(e) => change(i, { label: e.target.value || " " })} />
          </label>
          <label className="block">Detail
            <input className="block w-full rounded border p-1.5" maxLength={240} value={h.detail ?? ""} onChange={(e) => change(i, { detail: e.target.value || undefined })} />
          </label>
          <label className="block">Link (https:// or /page, optional)
            <input className="block w-full rounded border p-1.5" maxLength={500} value={h.href ?? ""} onChange={(e) => change(i, { href: e.target.value || undefined })} />
          </label>
          {AXES.map(([axis, label]) => (
            <label key={axis} className="block">{label} · {h[axis].toFixed(2)}
              <input className="block w-full" type="range" min={-1.2} max={1.2} step={0.02} value={h[axis]} onChange={(e) => change(i, { [axis]: Number(e.target.value) })} />
            </label>
          ))}
          <button type="button" className="underline" onClick={() => save(hotspots.filter((_, j) => j !== i))}>Remove hotspot</button>
        </div>
      ))}
      <button type="button" className="rounded border px-2 py-1" disabled={hotspots.length >= 12}
        onClick={() => save([...hotspots, { label: `Point ${hotspots.length + 1}`, x: 0, y: 0.4, z: 0.6 }])}>+ Add hotspot</button>
    </fieldset>
  );
}
