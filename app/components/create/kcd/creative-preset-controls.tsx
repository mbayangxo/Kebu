"use client";

import { useEffect, useId, useState } from "react";
import { applyCreativePresetOps, extractCreativePreset, isPresetEligible, type CreativePresetPayload, type KcdNode, type Op } from "@/lib/creative-core";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";

const style = { borderColor: BUILDER.border, background: BUILDER.surface, color: BUILDER.ink, colorScheme: BUILDER.colorScheme };
const field = "w-full rounded-lg border px-2.5 py-2 text-[12px]";
const buttonClass = "rounded-lg border px-2.5 py-1.5 text-[12px] font-medium disabled:opacity-50";

type SavedPreset = { id: string; name: string; source_type: string; payload: CreativePresetPayload };

/**
 * Reusable custom effects / animation presets (item 12) — save the selected element's own
 * motion/interaction/parallax as a named preset, or apply a previously saved one. Always
 * produces the exact same ops a manual inspector edit would, through the caller's real `submit`
 * — never a separate mutation path, never a second animation engine.
 */
export function KcdCreativePresetControls({ node, submit }: { node: KcdNode; submit: (label: string, ops: () => Op[]) => void }) {
  const id = useId();
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [askInstruction, setAskInstruction] = useState("");
  const [askBusy, setAskBusy] = useState(false);
  const eligible = isPresetEligible(node.type);
  // D32: Yandé may choose WHICH of this person's own real saved presets to apply — never author
  // one, never edit its values. The client sends only {id,name,sourceType} (never full payloads)
  // and, on a real chosen id, applies it through the exact same applyCreativePresetOps() /
  // submit() path "Apply" already uses (lib/yande/creative-preset-select.ts).
  const ask = async () => {
    const instruction = askInstruction.trim();
    if (!instruction || askBusy || !presets.length) return;
    setAskBusy(true); setStatus(null);
    try {
      const response = await fetch("/api/create/preset-apply-suggestion", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, presets: presets.map((p) => ({ id: p.id, name: p.name, sourceType: p.source_type })) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) { setStatus(typeof body?.error === "string" ? body.error : "Yande couldn't choose a preset."); return; }
      if (!body?.chosenId) { setStatus("Yande wasn't sure which preset you meant — try being more specific."); return; }
      const preset = presets.find((p) => p.id === body.chosenId);
      if (!preset) { setStatus("Yande chose a preset that's no longer in your list. Reload presets and try again."); return; }
      const applied = applyCreativePresetOps(node, preset.payload);
      if (!applied.ok) { setStatus(applied.error); return; }
      submit(`Apply preset "${preset.name}"`, () => applied.ops);
      setStatus(`Applied "${preset.name}" to this element.`);
      setAskInstruction("");
    } finally { setAskBusy(false); }
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/api/create/presets", { credentials: "include" })
      .then(async response => {
        if (!response.ok) throw new Error("Preset request failed");
        const body = await response.json();
        if (!Array.isArray(body?.presets)) throw new Error("Invalid preset list");
        if (!cancelled) setPresets(body.presets);
      })
      .catch(() => { if (!cancelled) setStatus("Could not load saved presets. Reopen the inspector to retry."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  if (!eligible) return null;

  const save = async () => {
    const extracted = extractCreativePreset(node, name);
    if (!extracted.ok) { setStatus(extracted.error); return; }
    setStatus(null);
    try {
      const response = await fetch("/api/create/presets", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: extracted.preset.name, sourceType: node.type, preset: extracted.preset }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.preset) { setStatus(typeof body?.error === "string" ? body.error : "Could not save this preset."); return; }
      setPresets((prev) => [body.preset, ...prev]);
      setName("");
      setStatus(`Saved "${extracted.preset.name}" — reusable on any eligible element.`);
    } catch {
      setStatus("Could not save this preset right now.");
    }
  };

  const applySelected = () => {
    const preset = presets.find((p) => p.id === selectedId);
    if (!preset) { setStatus("Choose a saved preset first."); return; }
    const applied = applyCreativePresetOps(node, preset.payload);
    if (!applied.ok) { setStatus(applied.error); return; }
    submit(`Apply preset "${preset.name}"`, () => applied.ops);
    setStatus(`Applied "${preset.name}" to this element.`);
  };

  return <details className="border-t pt-3" style={{ borderColor: BUILDER.border }}>
    <summary className="cursor-pointer text-[12px] font-semibold">Reusable presets</summary>
    <div className="space-y-3 pt-3">
      <label htmlFor={id} className="block space-y-1 text-[12px]">Save this element's motion, interaction and parallax as a preset
        <div className="flex gap-2">
          <input id={id} className={field} style={style} placeholder="Preset name, e.g. “Drift and lift”" value={name} onChange={(e) => setName(e.target.value)} />
          <button type="button" className={buttonClass} style={style} disabled={!name.trim()} onClick={() => void save()}>Save</button>
        </div>
      </label>
      <label className="block space-y-1 text-[12px]">Apply a saved preset to this element
        <div className="flex gap-2">
          <select className={field} style={style} value={selectedId} onChange={(e) => setSelectedId(e.target.value)} disabled={loading || !presets.length}>
            <option value="">{loading ? "Loading…" : presets.length ? "Choose a preset" : "No saved presets yet"}</option>
            {presets.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.source_type})</option>)}
          </select>
          <button type="button" className={buttonClass} style={style} disabled={!selectedId} onClick={applySelected}>Apply</button>
        </div>
      </label>
      <p className="text-[11px]" style={{ color: BUILDER.muted }}>Presets apply on top of this element's own motion/interaction/parallax — only the effects the preset saved change; everything else this element already has stays as it is.</p>
      {presets.length > 0 && <label className="block space-y-1 text-[12px]">Ask Yandé which saved preset to apply
        <div className="flex gap-2">
          <input aria-label="Ask Yandé which saved preset to apply" className={field} style={style} placeholder="Ask Yandé, e.g. “apply Drift and lift”" maxLength={300} value={askInstruction} onChange={(e) => setAskInstruction(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void ask(); } }} />
          <button type="button" className={buttonClass} style={style} disabled={askBusy || !askInstruction.trim()} onClick={() => void ask()}>{askBusy ? "Asking…" : "Ask"}</button>
        </div>
      </label>}
      {status ? <p role="status" className="text-[11px]">{status}</p> : null}
    </div>
  </details>;
}
