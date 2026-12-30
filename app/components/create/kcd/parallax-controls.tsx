"use client";

import { useId, useState } from "react";
import { canonicalStringify, defaultNativeParallax, nativeParallaxEnabled, nativeParallaxSchema, resolveParallaxForDevice, type Device, type KcdNode, type NativeParallax, type Op } from "@/lib/creative-core";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";

const style = { borderColor: BUILDER.border, background: BUILDER.surface, color: BUILDER.ink, colorScheme: BUILDER.colorScheme };
const field = "w-full rounded-lg border px-2.5 py-2 text-[12px]";
const easingOptions = ["linear", "smooth", "in", "out", "hold", "in-out-quad"] as const;

function NumberField({ label, value, min, max, step = 1, onCommit }: { label: string; value: number; min: number; max: number; step?: number; onCommit: (n: number) => void }) {
  const id = useId(), [draft, setDraft] = useState(String(value));
  const commit = () => { if (draft !== String(value)) onCommit(draft.trim() ? Number(draft) : NaN); };
  return <label htmlFor={id} className="block space-y-1 text-[12px]">{label}<input id={id} type="number" min={min} max={max} step={step} className={field} style={style} value={draft} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); commit(); } }} /></label>;
}

/** Scrolls the canvas (or the device-preview iframe) to preview parallax at a chosen scroll
 * position — real browser scroll, not a simulated number, so it matches what a visitor sees. */
function ScrollScrubber({ device }: { device: Device }) {
  const [status, setStatus] = useState("");
  const targetWindow = (): Window | null => {
    if (device === "desktop") return window;
    const frame = window.document.querySelector<HTMLIFrameElement>(`iframe[title="${device} preview"]`);
    return frame?.contentWindow ?? null;
  };
  const scrub = (fraction: number) => {
    const view = targetWindow();
    if (!view) { setStatus("Select a visible canvas to preview."); return; }
    const max = Math.max(0, view.document.documentElement.scrollHeight - view.innerHeight);
    view.scrollTo({ top: Math.round(max * fraction), behavior: "auto" });
    setStatus("");
  };
  return <div className="space-y-1">
    <label className="block space-y-1 text-[12px]">Preview scroll position
      <input aria-label="Preview scroll position" type="range" min={0} max={100} defaultValue={0} className="w-full" onChange={(e) => scrub(Number(e.target.value) / 100)} onInput={(e) => scrub(Number((e.target as HTMLInputElement).value) / 100)} />
    </label>
    <p className="text-[11px]" style={{ color: BUILDER.muted }}>Drag to scrub the real canvas scroll and see every layer's parallax update live.{status ? ` ${status}` : ""}</p>
  </div>;
}

export function KcdParallaxControls({ node, device, submit }: { node: KcdNode; device: Device; submit: (label: string, ops: () => Op[]) => void }) {
  const parsed = nativeParallaxSchema.safeParse(node.parallax);
  const parallax = parsed.success ? parsed.data : undefined;
  const unsupported = node.parallax !== undefined && !parallax;
  const [showScrub, setShowScrub] = useState(false);
  const [askInstruction, setAskInstruction] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const [askStatus, setAskStatus] = useState<string | null>(null);
  const save = (next: NativeParallax | null) => submit("Change parallax", () => [{ op: "setParallax", id: node.id, value: next }]);
  const change = <K extends keyof NativeParallax>(key: K, value: NativeParallax[K]) => save({ ...(parallax ?? defaultNativeParallax), [key]: value });
  const changeDevice = (patch: Partial<NonNullable<NativeParallax["devices"]>["tablet"]>) => {
    if (!parallax || device === "desktop") return;
    save({ ...parallax, devices: { ...parallax.devices, [device]: { ...parallax.devices?.[device], ...patch } } });
  };
  const deviceOverride = device === "desktop" ? undefined : parallax?.devices?.[device];
  const effective = parallax ? resolveParallaxForDevice(parallax, device) : undefined;
  const ask = async () => {
    const instruction = askInstruction.trim();
    if (!instruction || askBusy) return;
    setAskBusy(true); setAskStatus(null);
    try {
      const response = await fetch("/api/create/parallax-edit-suggestion", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, parallax }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.parallax) { setAskStatus(typeof body?.error === "string" ? body.error : "Yande couldn't suggest that change."); return; }
      // The server already merged and re-validated the suggestion into the full real settings
      // (lib/yande/creative-tools.ts) — this is a no-op check, not a second validation.
      if (canonicalStringify(body.parallax) === canonicalStringify(parallax ?? defaultNativeParallax)) { setAskStatus("Yande wasn't sure what to change — try being more specific."); return; }
      save(body.parallax);
      setAskStatus("Applied Yande's suggestion."); setAskInstruction("");
    } finally { setAskBusy(false); }
  };

  return <details className="border-t pt-3" style={{ borderColor: BUILDER.border }}>
    <summary className="cursor-pointer text-[12px] font-semibold">Parallax &amp; scroll choreography</summary>
    <div className="space-y-3 pt-3">
      {unsupported ? <p role="alert" className="text-[12px]">These saved parallax settings are unsupported. Their content is preserved.</p> : null}
      <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={parallax !== undefined} disabled={unsupported} onChange={e => e.target.checked ? change("enabled", true) : save(null)} />Move this element as the visitor scrolls, moves the mouse, or touches the screen</label>
      <div className="flex gap-2">
        <input aria-label="Ask Yandé to adjust this element's parallax" className={field} style={style} placeholder="Ask Yandé, e.g. “make it drift up slower”" value={askInstruction} onChange={e => setAskInstruction(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void ask(); } }} />
        <button type="button" className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium disabled:opacity-50" style={style} disabled={askBusy || !askInstruction.trim()} onClick={() => void ask()}>{askBusy ? "Asking…" : "Ask"}</button>
      </div>
      {askStatus ? <p role="status" className="text-[11px]">{askStatus}</p> : null}
      {parallax ? <>
        <label className="block space-y-1 text-[12px]">Movement<select className={field} style={style} value={parallax.axis} onChange={e => change("axis", e.target.value as NativeParallax["axis"])}>
          <option value="x">Horizontal only</option><option value="y">Vertical only</option><option value="both">Horizontal + vertical (combined)</option><option value="path">Custom diagonal / motion path</option>
        </select></label>
        {parallax.axis !== "path" ? <div className="grid grid-cols-2 gap-2">
          <NumberField key={`xs:${parallax.xSpeed}`} label="Horizontal speed (negative reverses)" value={parallax.xSpeed} min={-3} max={3} step={0.05} onCommit={v => change("xSpeed", v)} />
          <NumberField key={`ys:${parallax.ySpeed}`} label="Vertical speed (negative reverses)" value={parallax.ySpeed} min={-3} max={3} step={0.05} onCommit={v => change("ySpeed", v)} />
        </div> : <PathEditor parallax={parallax} onChange={(path) => change("path", path)} />}
        <div className="grid grid-cols-2 gap-2">
          <NumberField key={`xd:${parallax.xDistancePx}`} label="Horizontal distance (px)" value={parallax.xDistancePx} min={0} max={2000} onCommit={v => change("xDistancePx", v)} />
          <NumberField key={`yd:${parallax.yDistancePx}`} label="Vertical distance (px)" value={parallax.yDistancePx} min={0} max={2000} onCommit={v => change("yDistancePx", v)} />
        </div>
        <label className="block space-y-1 text-[12px]">Easing<select className={field} style={style} value={parallax.easing} onChange={e => change("easing", e.target.value as NativeParallax["easing"])}>{easingOptions.map(v => <option key={v} value={v}>{v}</option>)}</select></label>

        <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={nativeParallaxEnabled(parallax, device)} onChange={e => device === "desktop" ? change("enabled", e.target.checked) : changeDevice({ enabled: e.target.checked })} />Move on {device === "mobile" ? "phone" : device}</label>
        {device !== "desktop" ? <div className="grid grid-cols-2 gap-2">
          <NumberField key={`dxs:${deviceOverride?.xSpeed ?? parallax.xSpeed}`} label={`Horizontal speed (${device})`} value={deviceOverride?.xSpeed ?? parallax.xSpeed} min={-3} max={3} step={0.05} onCommit={v => changeDevice({ xSpeed: v })} />
          <NumberField key={`dys:${deviceOverride?.ySpeed ?? parallax.ySpeed}`} label={`Vertical speed (${device})`} value={deviceOverride?.ySpeed ?? parallax.ySpeed} min={-3} max={3} step={0.05} onCommit={v => changeDevice({ ySpeed: v })} />
        </div> : null}
        {device !== "desktop" && deviceOverride ? <button type="button" className="text-[11px] underline" onClick={() => { const devices = { ...parallax.devices }; delete devices[device]; save({ ...parallax, devices }); }}>Use desktop settings for {device === "mobile" ? "phone" : device}</button> : null}

        <details className="space-y-2 border-t pt-2" style={{ borderColor: BUILDER.border }}>
          <summary className="cursor-pointer text-[12px] font-semibold">Pin this element while scrolling</summary>
          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={parallax.pin.enabled} onChange={e => change("pin", { ...parallax.pin, enabled: e.target.checked })} />Hold in place for part of the scroll</label>
            {parallax.pin.enabled ? <>
              <div className="grid grid-cols-2 gap-2">
                <NumberField key={`pstart:${parallax.pin.startOffsetPx}`} label="Start offset (px)" value={parallax.pin.startOffsetPx} min={-2000} max={2000} onCommit={v => change("pin", { ...parallax.pin, startOffsetPx: v })} />
                <NumberField key={`pdur:${parallax.pin.durationPx}`} label="Pinned duration (px)" value={parallax.pin.durationPx} min={100} max={20000} onCommit={v => change("pin", { ...parallax.pin, durationPx: v })} />
              </div>
              <label className="block space-y-1 text-[12px]">On release<select className={field} style={style} value={parallax.pin.release} onChange={e => change("pin", { ...parallax.pin, release: e.target.value as "snap" | "fade" })}><option value="snap">Snap back into the page flow</option><option value="fade">Fade out as it releases</option></select></label>
              <p className="text-[11px]" style={{ color: BUILDER.muted }}>Pinning applies to sections, groups and other flow elements. A freely positioned (dragged) child keeps its parallax movement but is not pinned, since pinning needs room to hold its place in the page.</p>
            </> : null}
          </div>
        </details>

        <details className="space-y-2 border-t pt-2" style={{ borderColor: BUILDER.border }}>
          <summary className="cursor-pointer text-[12px] font-semibold">Mouse &amp; touch</summary>
          <div className="space-y-2 pt-2">
            <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={parallax.input.scroll} onChange={e => change("input", { ...parallax.input, scroll: e.target.checked })} />Respond to scrolling</label>
            <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={parallax.input.mouse.enabled} onChange={e => change("input", { ...parallax.input, mouse: { ...parallax.input.mouse, enabled: e.target.checked } })} />Respond to the mouse</label>
            {parallax.input.mouse.enabled ? <NumberField key={`mstr:${parallax.input.mouse.strength}`} label="Mouse strength" value={parallax.input.mouse.strength} min={0} max={1} step={0.05} onCommit={v => change("input", { ...parallax.input, mouse: { ...parallax.input.mouse, strength: v } })} /> : null}
            <label className="flex items-center gap-2 text-[12px]"><input type="checkbox" checked={parallax.input.touch.enabled} onChange={e => change("input", { ...parallax.input, touch: { ...parallax.input.touch, enabled: e.target.checked } })} />Respond to touch</label>
            {parallax.input.touch.enabled ? <NumberField key={`tstr:${parallax.input.touch.strength}`} label="Touch strength" value={parallax.input.touch.strength} min={0} max={1} step={0.05} onCommit={v => change("input", { ...parallax.input, touch: { ...parallax.input.touch, strength: v } })} /> : null}
          </div>
        </details>

        <label className="block space-y-1 text-[12px]">When a visitor prefers reduced motion<select className={field} style={style} value={parallax.reducedMotion} onChange={e => change("reducedMotion", e.target.value as NativeParallax["reducedMotion"])}>
          <option value="static">Show the settled position, no movement</option>
          <option value="fade">Fade in gently once, no movement</option>
          <option value="disable">Stay completely still</option>
        </select></label>

        <button type="button" className="rounded-lg border px-2.5 py-1.5 text-[12px] font-medium" style={style} aria-expanded={showScrub} onClick={() => setShowScrub(v => !v)}>{showScrub ? "Hide" : "Preview"} scroll scrubber</button>
        {showScrub ? <ScrollScrubber device={device} /> : null}
        {effective ? <p className="text-[11px]" style={{ color: BUILDER.muted }}>Effective on {device === "mobile" ? "phone" : device}: {effective.enabled ? `${effective.xSpeed}× horizontal, ${effective.ySpeed}× vertical` : "off"}.</p> : null}
      </> : null}
    </div>
  </details>;
}

function PathEditor({ parallax, onChange }: { parallax: NativeParallax; onChange: (path: NonNullable<NativeParallax["path"]>) => void }) {
  const path = parallax.path ?? [{ progress: 0, x: 0, y: 0 }, { progress: 1, x: 0, y: 100 }];
  const patch = (index: number, key: "progress" | "x" | "y", value: number) => onChange(path.map((p, i) => i === index ? { ...p, [key]: value } : p));
  return <div className="space-y-2 rounded-lg border p-2" style={style}>
    <p className="text-[11px]" style={{ color: BUILDER.muted }}>Keyframes along this element's own scroll travel (0 = start, 1 = end), as a percent of its horizontal/vertical distance.</p>
    {path.map((point, index) => <div key={index} className="grid grid-cols-4 gap-1">
      <NumberField label="At" value={point.progress} min={0} max={1} step={0.05} onCommit={v => patch(index, "progress", v)} />
      <NumberField label="X %" value={point.x} min={-100} max={100} onCommit={v => patch(index, "x", v)} />
      <NumberField label="Y %" value={point.y} min={-100} max={100} onCommit={v => patch(index, "y", v)} />
      <button type="button" className="self-end text-[11px] underline" disabled={path.length <= 2} onClick={() => onChange(path.filter((_, i) => i !== index))}>Remove</button>
    </div>)}
    <button type="button" className="text-[11px] underline" disabled={path.length >= 12} onClick={() => onChange([...path, { progress: 1, x: 0, y: 0 }])}>Add keyframe</button>
  </div>;
}
