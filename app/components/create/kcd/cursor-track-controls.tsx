"use client";

import { useId, useState } from "react";
import { defaultNativeCursorTrack, nativeCursorTrackEnabled, nativeCursorTrackSchema, type Device, type KcdNode, type NativeCursorTrack, type Op } from "@/lib/creative-core";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";
import { applyCursorTrackEditPatch } from "@/lib/yande/cursor-track-edit";

const style = { borderColor: BUILDER.border, background: BUILDER.surface, color: BUILDER.ink, colorScheme: BUILDER.colorScheme };
const field = "w-full rounded-lg border px-2.5 py-2 text-[12px]";

function NumberField({ label, value, min, max, step = 1, onCommit }: { label: string; value: number; min: number; max: number; step?: number; onCommit: (n: number) => void }) {
  const id = useId(), [draft, setDraft] = useState(String(value));
  const commit = () => { if (draft !== String(value)) onCommit(draft.trim() ? Number(draft) : NaN); };
  return <label htmlFor={id} className="block space-y-1 text-[12px]">{label}<input id={id} type="number" min={min} max={max} step={step} className={field} style={style} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} /></label>;
}

/**
 * Cursor-following "eyes" (section C / acceptance test H1): turn a segmented photo or video
 * region into something that visibly looks toward the visitor's cursor, within a bounded
 * socket radius. Only offered for image/video — the capability system (image/video's own
 * `caps(...)` list) already gates this at the type level; this panel only renders when the
 * node is eligible, same convention as parallax's own controls component.
 */
export function KcdCursorTrackControls({ node, device, submit }: { node: KcdNode; device: Device; submit: (label: string, ops: () => Op[]) => void }) {
  // Every hook below must run before the image/video type gate's early return, so this
  // component's hook order stays identical across renders even though the panel that mounts it
  // (primitive-panel.tsx) already keys it by node id and type, which would otherwise mask this.
  const [askInstruction, setAskInstruction] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askStatus, setAskStatus] = useState<string | null>(null);
  if (node.type !== "image" && node.type !== "video") return null;
  const parsed = nativeCursorTrackSchema.safeParse(node.cursorTrack);
  const track = parsed.success ? parsed.data : undefined;
  const unsupported = node.cursorTrack !== undefined && !track;
  const save = (next: NativeCursorTrack | null) => submit("Change cursor tracking", () => [{ op: "setCursorTrack", id: node.id, value: next }]);
  const change = <K extends keyof NativeCursorTrack>(key: K, value: NativeCursorTrack[K]) => save({ ...(track ?? defaultNativeCursorTrack), [key]: value });
  const changeDevice = (patch: Partial<NonNullable<NativeCursorTrack["devices"]>["tablet"]>) => {
    if (!track || device === "desktop") return;
    save({ ...track, devices: { ...track.devices, [device]: { ...track.devices?.[device], ...patch } } });
  };
  const deviceOverride = device === "desktop" ? undefined : track?.devices?.[device];
  const ask = async () => {
    const instruction = askInstruction.trim();
    if (!instruction || askBusy) return;
    setAskBusy(true); setAskStatus(null);
    try {
      const response = await fetch("/api/create/cursor-track-edit-suggestion", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, track }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.patch) { setAskStatus(typeof body?.error === "string" ? body.error : "Yande couldn't suggest that change."); return; }
      if (Object.keys(body.patch).length === 0) { setAskStatus("Yande wasn't sure what to change — try being more specific."); return; }
      const result = applyCursorTrackEditPatch(track, body.patch);
      if (!result.ok) { setAskStatus(result.error); return; }
      save(result.track);
      setAskStatus("Applied Yande's suggestion."); setAskInstruction("");
    } finally { setAskBusy(false); }
  };

  return <details className="border-t pt-3" style={{ borderColor: BUILDER.border }}>
    <summary className="cursor-pointer text-[12px] font-semibold">Cursor-following eyes</summary>
    <div className="space-y-3 pt-3">
      {unsupported ? <p role="alert" className="text-[12px]">These saved cursor-tracking settings are unsupported. Their content is preserved.</p> : null}
      <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={track !== undefined} disabled={unsupported} onChange={e => e.target.checked ? change("enabled", true) : save(null)} />Shift this element toward the visitor's cursor, within a small radius</label>
      <div className="flex gap-2">
        <input aria-label="Ask Yandé to adjust this element's cursor tracking" className={field} style={style} placeholder="Ask Yandé, e.g. “track the cursor more strongly, in a smaller radius”" value={askInstruction} onChange={e => setAskInstruction(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void ask(); } }} />
        <button type="button" className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium disabled:opacity-50" style={style} disabled={askBusy || !askInstruction.trim()} onClick={() => void ask()}>{askBusy ? "Asking…" : "Ask"}</button>
      </div>
      {askStatus ? <p role="status" className="text-[11px]">{askStatus}</p> : null}
      {track ? <>
        <NumberField key={`max:${track.maxOffsetPx}`} label="How far it can shift (px) — the socket radius" value={track.maxOffsetPx} min={1} max={60} onCommit={v => change("maxOffsetPx", v)} />
        <NumberField key={`str:${track.strength}`} label="Strength (0 = ignores the cursor, 1 = fully tracks it)" value={track.strength} min={0} max={1} step={0.05} onCommit={v => change("strength", v)} />
        <NumberField key={`reach:${track.reachPx}`} label="Reach (px) — how far away the cursor can be before it saturates" value={track.reachPx} min={10} max={4000} onCommit={v => change("reachPx", v)} />

        <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={nativeCursorTrackEnabled(track, device)} onChange={e => device === "desktop" ? change("enabled", e.target.checked) : changeDevice({ enabled: e.target.checked })} />Track the cursor on {device === "mobile" ? "phone" : device}</label>
        {device !== "desktop" && deviceOverride ? <button type="button" className="text-[11px] underline" onClick={() => { const devices = { ...track.devices }; delete devices[device]; save({ ...track, devices }); }}>Use desktop settings for {device === "mobile" ? "phone" : device}</button> : null}

        <label className="block space-y-1 text-[12px]">When a visitor prefers reduced motion<select className={field} style={style} value={track.reducedMotion} onChange={e => change("reducedMotion", e.target.value as NativeCursorTrack["reducedMotion"])}>
          <option value="static">Show the resting position, no tracking</option>
          <option value="disable">Stay completely still</option>
        </select></label>
      </> : null}
      <p className="text-[11px]" style={{ color: BUILDER.muted }}>Works best on a tightly cropped eye, pupil, or similar small region placed over a stationary photo — not the whole photo itself.</p>
    </div>
  </details>;
}
