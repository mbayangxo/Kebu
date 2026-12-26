"use client";

import { useState } from "react";
import { expandSpace, pruneSpace, type ImmersiveSpace } from "@/lib/create/immersive-space";
import {
  SCREEN_OBJECT_TYPES,
  TIMELINE_PROPERTIES,
  type Action,
  type Interaction,
  type Surface,
  type Timeline,
  type Trigger,
} from "@/lib/create/space-interactions";

/**
 * No-code editor for what a 3D space does: screens (what each screen shows
 * and how its video plays), rules (when → if → do) and timelines (keyframed
 * object motion driven by time, scroll or chapters). Every change goes
 * through the inspector's commit, so an edit that would break the space is
 * refused with a reason instead of being saved.
 */
export function SpaceInteractionEditor({ space, commit, field }: { space: ImmersiveSpace; commit: (next: ImmersiveSpace) => void; field: string }) {
  const objects = expandSpace(space);
  const screenObjects = objects.filter((o) => (SCREEN_OBJECT_TYPES as readonly string[]).includes(o.type));
  const surfaces = space.surfaces ?? [];
  const rules = space.interactions ?? [];
  const timelines = space.timelines ?? [];
  const nextId = (prefix: string, taken: { id: string }[]) => {
    let k = taken.length + 1;
    while (taken.some((t) => t.id === `${prefix}-${k}`)) k++;
    return `${prefix}-${k}`;
  };
  const setSurface = (n: number, patch: Partial<Surface>) => commit({ ...space, surfaces: surfaces.map((s, k) => (k === n ? { ...s, ...patch } : s)) });
  const setRule = (n: number, patch: Partial<Interaction>) => commit({ ...space, interactions: rules.map((r, k) => (k === n ? { ...r, ...patch } : r)) });
  const setTimeline = (n: number, patch: Partial<Timeline>) => commit({ ...space, timelines: timelines.map((t, k) => (k === n ? { ...t, ...patch } : t)) });
  const btn = "rounded border px-2 py-1";
  const targets = [...objects.map((o) => ({ id: o.id, label: `${o.label ?? o.id} (${o.type})` })), ...surfaces.map((s) => ({ id: s.id, label: `${s.id} (screen content)` }))];

  return (
    <div className="space-y-3" data-testid="space-interaction-editor">
      {/* ---------- Screens ---------- */}
      <fieldset className="space-y-2 rounded border p-2">
        <legend>Screens</legend>
        <p className="text-[11px] opacity-70">Pictures and videos shown on televisions, phones, laptops, billboards, cinema screens and frames.</p>
        {surfaces.map((sf, n) => (
          <details key={sf.id} className="rounded border p-2" open={n === 0}>
            <summary>{sf.id} → {sf.objectId}</summary>
            <div className="mt-2 grid grid-cols-2 gap-1">
              <label>On object<select className={field} aria-label={`${sf.id} object`} value={sf.objectId} onChange={(e) => setSurface(n, { objectId: e.target.value })}>
                {screenObjects.map((o) => <option key={o.id} value={o.id}>{o.label ?? o.id}</option>)}</select></label>
              <label>Look<select className={field} aria-label={`${sf.id} look`} value={sf.look} onChange={(e) => setSurface(n, { look: e.target.value as Surface["look"] })}>
                <option value="clean">Clean glass</option><option value="crt">Vintage CRT</option><option value="led">LED panel</option></select></label>
              <label>Fit<select className={field} aria-label={`${sf.id} fit`} value={sf.fit} onChange={(e) => setSurface(n, { fit: e.target.value as Surface["fit"] })}>
                <option value="cover">Fill</option><option value="contain">Whole picture</option></select></label>
              <label>Video follows<select className={field} aria-label={`${sf.id} sync`} value={sf.playback.sync === "timeline" ? `timeline:${sf.playback.timelineId ?? ""}` : sf.playback.sync}
                onChange={(e) => {
                  const v = e.target.value;
                  setSurface(n, { playback: v.startsWith("timeline:") ? { ...sf.playback, sync: "timeline", timelineId: v.slice(9) } : { ...sf.playback, sync: v as "none" | "scroll", timelineId: undefined } });
                }}>
                <option value="none">Its own clock</option><option value="scroll">Page scroll</option>
                {timelines.map((t) => <option key={t.id} value={`timeline:${t.id}`}>Timeline “{t.name ?? t.id}”</option>)}
              </select></label>
            </div>
            <div className="mt-1 flex gap-3">
              <label className="flex items-center gap-1"><input type="checkbox" checked={sf.playback.autoplay} aria-label={`${sf.id} autoplay`} onChange={(e) => setSurface(n, { playback: { ...sf.playback, autoplay: e.target.checked } })} />Autoplay</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={sf.playback.loop} onChange={(e) => setSurface(n, { playback: { ...sf.playback, loop: e.target.checked } })} />Loop</label>
            </div>
            <ol className="mt-2 space-y-1">
              {sf.items.map((it, k) => {
                const setItem = (patch: Partial<typeof it>) => setSurface(n, { items: sf.items.map((x, j) => (j === k ? { ...x, ...patch } : x)) });
                return (
                  <li key={k} className="space-y-1 rounded bg-black/5 p-1">
                    <input className={field} aria-label={`${sf.id} item ${k + 1} picture`} placeholder="Picture link (https:// or /path)" value={it.src} onChange={(e) => setItem({ src: e.target.value })} />
                    <input className={field} aria-label={`${sf.id} item ${k + 1} video`} placeholder="Video link (optional)" value={it.videoSrc ?? ""} onChange={(e) => setItem({ videoSrc: e.target.value || undefined })} />
                    <input className={field} aria-label={`${sf.id} item ${k + 1} title`} placeholder="Title (optional)" value={it.title ?? ""} onChange={(e) => setItem({ title: e.target.value || undefined })} />
                    <button type="button" className={btn} disabled={sf.items.length < 2} onClick={() => setSurface(n, { items: sf.items.filter((_, j) => j !== k) })}>Remove item</button>
                  </li>
                );
              })}
            </ol>
            <div className="mt-1 flex flex-wrap gap-1">
              <button type="button" className={btn} disabled={sf.items.length >= 60} onClick={() => setSurface(n, { items: [...sf.items, { src: sf.items.at(-1)!.src }] })}>Add item</button>
              <button type="button" className={btn} onClick={() => commit(pruneSpace({ ...space, surfaces: surfaces.filter((_, k) => k !== n) }))}>Delete screen content</button>
            </div>
          </details>
        ))}
        <div className="flex flex-wrap gap-1">
          {screenObjects.filter((o) => !surfaces.some((s) => s.objectId === o.id)).map((o) => (
            <button key={o.id} type="button" className={btn} onClick={() => commit({ ...space, surfaces: [...surfaces, { id: nextId("screen", surfaces), objectId: o.id, fit: "cover", look: o.type === "television" ? "crt" : o.type === "billboard" ? "led" : "clean", items: [{ src: "/templates/spaces/media/work-1.svg" }], playback: { autoplay: true, loop: true, muted: true, sync: "none" } }] })}>
              + content on {o.label ?? o.id}
            </button>
          ))}
          {!screenObjects.length ? <p className="text-[11px] opacity-70">Add a television, phone, laptop, billboard, cinema screen or frame under “Your objects” first.</p> : null}
        </div>
      </fieldset>

      {/* ---------- Rules ---------- */}
      <fieldset className="space-y-2 rounded border p-2">
        <legend>Rules · when → if → do</legend>
        {rules.map((r, n) => (
          <details key={r.id} className="rounded border p-2" data-testid={`rule-${r.id}`}>
            <summary>{r.name || r.id}</summary>
            <input className={`${field} mt-2`} aria-label={`${r.id} name`} placeholder="Name" value={r.name ?? ""} onChange={(e) => setRule(n, { name: e.target.value || undefined })} />
            <p className="mt-2 font-semibold">When</p>
            <TriggerEditor id={r.id} trigger={r.trigger} targets={targets} stops={space.stops} field={field} onChange={(trigger) => setRule(n, { trigger })} />
            <p className="mt-2 font-semibold">Only if</p>
            {r.conditions.map((c, k) => (
              <div key={k} className="grid grid-cols-[1fr_auto_1fr_auto] gap-1">
                <input className={field} aria-label={`${r.id} condition ${k + 1} key`} value={c.key} onChange={(e) => setRule(n, { conditions: r.conditions.map((x, j) => (j === k ? { ...x, key: e.target.value } : x)) })} />
                <select className={field} value={c.op} aria-label={`${r.id} condition ${k + 1} test`} onChange={(e) => setRule(n, { conditions: r.conditions.map((x, j) => (j === k ? { ...x, op: e.target.value as "equals" | "not-equals" } : x)) })}>
                  <option value="equals">is</option><option value="not-equals">is not</option></select>
                <input className={field} aria-label={`${r.id} condition ${k + 1} value`} value={String(c.value)} onChange={(e) => setRule(n, { conditions: r.conditions.map((x, j) => (j === k ? { ...x, value: parseValue(e.target.value) } : x)) })} />
                <button type="button" className={btn} aria-label={`Remove condition ${k + 1}`} onClick={() => setRule(n, { conditions: r.conditions.filter((_, j) => j !== k) })}>×</button>
              </div>
            ))}
            <button type="button" className={`${btn} mt-1`} disabled={r.conditions.length >= 6} onClick={() => setRule(n, { conditions: [...r.conditions, { key: Object.keys(space.state ?? {})[0] ?? "mode", op: "equals", value: true }] })}>Add condition</button>
            <p className="mt-2 font-semibold">Do</p>
            {r.actions.map((a, k) => (
              <div key={k} className="flex gap-1">
                <ActionEditor id={`${r.id} action ${k + 1}`} action={a} space={space} field={field}
                  onChange={(next) => setRule(n, { actions: r.actions.map((x, j) => (j === k ? next : x)) })} />
                <button type="button" className={btn} disabled={r.actions.length < 2} aria-label={`Remove action ${k + 1}`} onClick={() => setRule(n, { actions: r.actions.filter((_, j) => j !== k) })}>×</button>
              </div>
            ))}
            <div className="mt-1 flex flex-wrap gap-1">
              <button type="button" className={btn} disabled={r.actions.length >= 8} onClick={() => setRule(n, { actions: [...r.actions, defaultAction(space)] })}>Add action</button>
              <button type="button" className={btn} onClick={() => commit({ ...space, interactions: rules.filter((_, k) => k !== n) })}>Delete rule</button>
            </div>
          </details>
        ))}
        <button type="button" className={btn} disabled={rules.length >= 60 || !objects.length} onClick={() => commit({ ...space, interactions: [...rules, { id: nextId("rule", rules), trigger: { type: "click", target: objects[0]!.id }, conditions: [], actions: [defaultAction(space)] }] })}>Add rule</button>
        <StateEditor space={space} commit={commit} field={field} />
      </fieldset>

      {/* ---------- Timelines ---------- */}
      <fieldset className="space-y-2 rounded border p-2">
        <legend>Timelines</legend>
        {timelines.map((t, n) => <TimelineEditor key={t.id} t={t} objects={objects} field={field} onChange={(patch) => setTimeline(n, patch)} onDelete={() => commit(pruneSpace({ ...space, timelines: timelines.filter((_, k) => k !== n) }))} />)}
        <button type="button" className={btn} disabled={timelines.length >= 20 || !objects.length} onClick={() => commit({ ...space, timelines: [...timelines, { id: nextId("timeline", timelines), duration: 2, drive: "time", loop: false, autoplay: false, tracks: [{ objectId: objects[0]!.id, property: "y", keys: [{ t: 0, value: 0, ease: "in-out" }, { t: 2, value: 0.3, ease: "in-out" }] }] }] })}>Add timeline</button>
      </fieldset>
    </div>
  );
}

function parseValue(v: string): string | number | boolean {
  if (v === "true") return true;
  if (v === "false") return false;
  if (v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return v;
}

function defaultAction(space: ImmersiveSpace): Action {
  const s = space.surfaces?.[0];
  if (s) return { type: "next-item", surfaceId: s.id };
  return { type: "go-to-chapter", stopId: space.stops[0]!.id };
}

const TRIGGER_LABEL: Record<Trigger["type"], string> = {
  click: "Visitor clicks / taps", hover: "Pointer rests on", "chapter-enter": "Chapter opens", key: "Key pressed",
  "scroll-past": "Page scrolls past", timer: "Every few seconds", load: "Space loads",
};

function TriggerEditor({ id, trigger, targets, stops, field, onChange }: {
  id: string; trigger: Trigger; targets: { id: string; label: string }[]; stops: ImmersiveSpace["stops"]; field: string; onChange: (t: Trigger) => void;
}) {
  const change = (type: Trigger["type"]): Trigger => {
    switch (type) {
      case "click": case "hover": return { type, target: targets[0]?.id ?? "" };
      case "chapter-enter": return { type, target: stops[0]!.id };
      case "key": return { type, key: "n" };
      case "scroll-past": return { type, at: 0.5 };
      case "timer": return { type, every: 5 };
      case "load": return { type };
    }
  };
  return (
    <div className="grid grid-cols-2 gap-1">
      <select className={field} aria-label={`${id} trigger`} value={trigger.type} onChange={(e) => onChange(change(e.target.value as Trigger["type"]))}>
        {(Object.keys(TRIGGER_LABEL) as Trigger["type"][]).map((k) => <option key={k} value={k}>{TRIGGER_LABEL[k]}</option>)}
      </select>
      {trigger.type === "click" || trigger.type === "hover" ? (
        <select className={field} aria-label={`${id} target`} value={trigger.target} onChange={(e) => onChange({ ...trigger, target: e.target.value })}>
          {targets.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
      ) : trigger.type === "chapter-enter" ? (
        <select className={field} aria-label={`${id} chapter`} value={trigger.target} onChange={(e) => onChange({ ...trigger, target: e.target.value })}>
          {stops.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
      ) : trigger.type === "key" ? (
        <input className={field} aria-label={`${id} key`} maxLength={12} value={trigger.key} onChange={(e) => e.target.value && onChange({ ...trigger, key: e.target.value })} />
      ) : trigger.type === "scroll-past" ? (
        <label className="flex items-center gap-1"><input type="range" min={0} max={1} step={0.05} aria-label={`${id} scroll point`} value={trigger.at} onChange={(e) => onChange({ ...trigger, at: Number(e.target.value) })} />{Math.round(trigger.at * 100)}%</label>
      ) : trigger.type === "timer" ? (
        <label className="flex items-center gap-1"><input className={field} type="number" min={0.5} max={600} step={0.5} aria-label={`${id} seconds`} value={trigger.every} onChange={(e) => onChange({ ...trigger, every: Math.max(0.5, Number(e.target.value) || 5) })} />s</label>
      ) : <span />}
    </div>
  );
}

const ACTION_LABEL: Record<Action["type"], string> = {
  "go-to-chapter": "Go to chapter", "next-item": "Next picture/video", "previous-item": "Previous picture/video", "set-item": "Show item number",
  play: "Play video", pause: "Pause video", "toggle-play": "Play / pause", "toggle-power": "Screen on / off",
  "play-timeline": "Play timeline", "reverse-timeline": "Play timeline backwards", "set-state": "Set value", "toggle-state": "Flip value", "open-link": "Open link",
  "enter-portal": "Enter another space (portal)",
  "open-panel": "Open a form or document",
};

function ActionEditor({ id, action, space, field, onChange }: { id: string; action: Action; space: ImmersiveSpace; field: string; onChange: (a: Action) => void }) {
  const surfaces = space.surfaces ?? [];
  const timelines = space.timelines ?? [];
  const make = (type: Action["type"]): Action | null => {
    const sid = surfaces[0]?.id, tid = timelines[0]?.id;
    switch (type) {
      case "go-to-chapter": return { type, stopId: space.stops[0]!.id };
      case "next-item": case "previous-item": case "play": case "pause": case "toggle-play": case "toggle-power": return sid ? { type, surfaceId: sid } : null;
      case "set-item": return sid ? { type, surfaceId: sid, index: 0 } : null;
      case "play-timeline": case "reverse-timeline": return tid ? { type, timelineId: tid } : null;
      case "set-state": return { type, key: "mode", value: true };
      case "toggle-state": return { type, key: "mode" };
      case "open-link": return { type, href: "/" };
      // A portal's target is another saved space's own id — this editor has
      // no registry of other spaces to default to, so the author fills in
      // the real one; the placeholder is only non-empty so the action
      // starts schema-valid (spaceId requires length ≥ 1) instead of
      // invisibly broken until they type something.
      case "enter-portal": return { type, spaceId: "other-space" };
      // A panel's content (a form, a generated document) is whatever the
      // host resolves `panelId` to — this editor has no registry of panels
      // either, same reasoning as the portal's own placeholder above.
      case "open-panel": return { type, panelId: "registration" };
    }
  };
  return (
    <div className="grid flex-1 grid-cols-2 gap-1">
      <select className={field} aria-label={`${id} type`} value={action.type} onChange={(e) => { const a = make(e.target.value as Action["type"]); if (a) onChange(a); }}>
        {(Object.keys(ACTION_LABEL) as Action["type"][]).map((k) => <option key={k} value={k} disabled={!make(k)}>{ACTION_LABEL[k]}</option>)}
      </select>
      {"surfaceId" in action ? (
        <select className={field} aria-label={`${id} screen`} value={action.surfaceId} onChange={(e) => onChange({ ...action, surfaceId: e.target.value })}>
          {surfaces.map((s) => <option key={s.id} value={s.id}>{s.id} ({s.objectId})</option>)}</select>
      ) : "timelineId" in action ? (
        <select className={field} aria-label={`${id} timeline`} value={action.timelineId} onChange={(e) => onChange({ ...action, timelineId: e.target.value })}>
          {timelines.map((t) => <option key={t.id} value={t.id}>{t.name ?? t.id}</option>)}</select>
      ) : action.type === "go-to-chapter" ? (
        <select className={field} aria-label={`${id} chapter`} value={action.stopId} onChange={(e) => onChange({ ...action, stopId: e.target.value })}>
          {space.stops.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>
      ) : action.type === "open-link" ? (
        <input className={field} aria-label={`${id} link`} value={action.href} placeholder="https://… or /page" onChange={(e) => onChange({ ...action, href: e.target.value })} />
      ) : action.type === "set-state" ? (
        <span className="grid grid-cols-2 gap-1">
          <input className={field} aria-label={`${id} value name`} value={action.key} onChange={(e) => e.target.value && onChange({ ...action, key: e.target.value })} />
          <input className={field} aria-label={`${id} value`} value={String(action.value)} onChange={(e) => onChange({ ...action, value: parseValue(e.target.value) })} />
        </span>
      ) : action.type === "toggle-state" ? (
        <input className={field} aria-label={`${id} value name`} value={action.key} onChange={(e) => e.target.value && onChange({ ...action, key: e.target.value })} />
      ) : action.type === "enter-portal" ? (
        <span className="grid grid-cols-2 gap-1">
          <input className={field} aria-label={`${id} portal space`} placeholder="Other space's id" value={action.spaceId} onChange={(e) => e.target.value && onChange({ ...action, spaceId: e.target.value })} />
          <input className={field} aria-label={`${id} portal chapter`} placeholder="Chapter there (optional)" value={action.stopId ?? ""} onChange={(e) => onChange({ ...action, stopId: e.target.value || undefined })} />
        </span>
      ) : action.type === "open-panel" ? (
        <input className={field} aria-label={`${id} panel`} placeholder="Form or document id" value={action.panelId} onChange={(e) => e.target.value && onChange({ ...action, panelId: e.target.value })} />
      ) : <span />}
      {action.type === "set-item" ? (
        <input className={field} type="number" min={1} max={60} aria-label={`${id} item number`} value={action.index + 1} onChange={(e) => onChange({ ...action, index: Math.max(0, Math.min(59, (Number(e.target.value) || 1) - 1)) })} />
      ) : null}
    </div>
  );
}

function StateEditor({ space, commit, field }: { space: ImmersiveSpace; commit: (s: ImmersiveSpace) => void; field: string }) {
  const state = space.state ?? {};
  const [name, setName] = useState("");
  return (
    <details className="rounded border p-2">
      <summary>Values rules remember ({Object.keys(state).length})</summary>
      {Object.entries(state).map(([k, v]) => (
        <div key={k} className="mt-1 grid grid-cols-[1fr_1fr_auto] gap-1">
          <span className="self-center">{k}</span>
          <input className={field} aria-label={`Start value of ${k}`} value={String(v)} onChange={(e) => commit({ ...space, state: { ...state, [k]: parseValue(e.target.value) } })} />
          <button type="button" className="rounded border px-2" aria-label={`Remove ${k}`} onClick={() => { const next = { ...state }; delete next[k]; commit({ ...space, state: next }); }}>×</button>
        </div>
      ))}
      <div className="mt-1 grid grid-cols-[1fr_auto] gap-1">
        <input className={field} aria-label="New value name" placeholder="e.g. lights" value={name} maxLength={32} onChange={(e) => setName(e.target.value.replace(/\s+/g, "-"))} />
        <button type="button" className="rounded border px-2" disabled={!name || name in state} onClick={() => { commit({ ...space, state: { ...state, [name]: false } }); setName(""); }}>Add</button>
      </div>
    </details>
  );
}

const PROP_LABEL: Record<(typeof TIMELINE_PROPERTIES)[number], string> = { x: "Move x (m)", y: "Move y (m)", z: "Move z (m)", rotationY: "Turn (°)", scale: "Scale (×)" };

function TimelineEditor({ t, objects, field, onChange, onDelete }: {
  t: Timeline; objects: { id: string; label?: string; type: string }[]; field: string; onChange: (p: Partial<Timeline>) => void; onDelete: () => void;
}) {
  const [sel, setSel] = useState<{ track: number; key: number } | null>(null);
  const setTrack = (i: number, patch: Partial<Timeline["tracks"][number]>) => onChange({ tracks: t.tracks.map((tr, k) => (k === i ? { ...tr, ...patch } : tr)) });
  const btn = "rounded border px-2 py-1";
  return (
    <details className="rounded border p-2" data-testid={`timeline-${t.id}`}>
      <summary>{t.name ?? t.id} · {t.duration}s · {t.drive === "time" ? "plays on its own" : t.drive === "scroll" ? "follows scroll" : "follows chapters"}</summary>
      <div className="mt-2 grid grid-cols-2 gap-1">
        <input className={field} aria-label={`${t.id} name`} placeholder="Name" value={t.name ?? ""} onChange={(e) => onChange({ name: e.target.value || undefined })} />
        <label className="flex items-center gap-1"><input className={field} type="number" min={0.2} max={120} step={0.1} aria-label={`${t.id} length`} value={t.duration} onChange={(e) => onChange({ duration: Math.max(0.2, Math.min(120, Number(e.target.value) || 1)) })} />s</label>
        <select className={field} aria-label={`${t.id} drive`} value={t.drive} onChange={(e) => onChange({ drive: e.target.value as Timeline["drive"] })}>
          <option value="time">Plays on its own</option><option value="scroll">Follows page scroll</option><option value="chapter">Follows chapters</option></select>
        <div className="flex gap-2">
          <label className="flex items-center gap-1"><input type="checkbox" checked={t.autoplay} onChange={(e) => onChange({ autoplay: e.target.checked })} />Autoplay</label>
          <label className="flex items-center gap-1"><input type="checkbox" checked={t.loop} onChange={(e) => onChange({ loop: e.target.checked })} />Loop</label>
        </div>
      </div>
      {t.tracks.map((tr, i) => (
        <div key={i} className="mt-2 space-y-1 rounded bg-black/5 p-1">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-1">
            <select className={field} aria-label={`${t.id} track ${i + 1} object`} value={tr.objectId} onChange={(e) => setTrack(i, { objectId: e.target.value })}>
              {objects.map((o) => <option key={o.id} value={o.id}>{o.label ?? o.id}</option>)}</select>
            <select className={field} aria-label={`${t.id} track ${i + 1} property`} value={tr.property} onChange={(e) => setTrack(i, { property: e.target.value as typeof tr.property })}>
              {TIMELINE_PROPERTIES.map((p) => <option key={p} value={p}>{PROP_LABEL[p]}</option>)}</select>
            <button type="button" className={btn} aria-label={`Remove track ${i + 1}`} onClick={() => onChange({ tracks: t.tracks.filter((_, k) => k !== i) })}>×</button>
          </div>
          {/* Keyframes on a bar: click the bar to add one, click a dot to edit it. */}
          <div role="group" aria-label={`${t.id} track ${i + 1} keyframes`} className="relative h-6 cursor-copy rounded bg-white"
            onClick={(e) => {
              if (e.target !== e.currentTarget || tr.keys.length >= 40) return;
              const r = e.currentTarget.getBoundingClientRect();
              const at = Math.round(((e.clientX - r.left) / r.width) * t.duration * 10) / 10;
              const keys = [...tr.keys, { t: at, value: tr.keys.at(-1)?.value ?? 0, ease: "in-out" as const }].sort((a, b) => a.t - b.t);
              setTrack(i, { keys });
              setSel({ track: i, key: keys.findIndex((k) => k.t === at) });
            }}>
            {tr.keys.map((k, j) => (
              <button key={j} type="button" aria-label={`Keyframe at ${k.t}s`} aria-pressed={sel?.track === i && sel.key === j}
                className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border ${sel?.track === i && sel.key === j ? "bg-black" : "bg-amber-400"}`}
                style={{ left: `${Math.min(100, (k.t / t.duration) * 100)}%` }} onClick={() => setSel({ track: i, key: j })} />
            ))}
          </div>
          {sel?.track === i && tr.keys[sel.key] ? (() => {
            const k = tr.keys[sel.key]!;
            const setKey = (patch: Partial<typeof k>) => setTrack(i, { keys: tr.keys.map((x, j) => (j === sel.key ? { ...x, ...patch } : x)).sort((a, b) => a.t - b.t) });
            return (
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1">
                <label>At (s)<input className={field} type="number" min={0} max={t.duration} step={0.1} aria-label="Keyframe time" value={k.t} onChange={(e) => setKey({ t: Math.max(0, Math.min(t.duration, Number(e.target.value) || 0)) })} /></label>
                <label>Value<input className={field} type="number" step={tr.property === "rotationY" ? 5 : 0.05} aria-label="Keyframe value" value={k.value} onChange={(e) => setKey({ value: Number(e.target.value) || 0 })} /></label>
                <label>Ease<select className={field} aria-label="Keyframe ease" value={k.ease} onChange={(e) => setKey({ ease: e.target.value as typeof k.ease })}>
                  <option value="in-out">Smooth</option><option value="out">Settle</option><option value="linear">Even</option><option value="step">Jump</option></select></label>
                <button type="button" className={`${btn} self-end`} disabled={tr.keys.length < 2} onClick={() => { setTrack(i, { keys: tr.keys.filter((_, j) => j !== sel.key) }); setSel(null); }}>Delete key</button>
              </div>
            );
          })() : null}
        </div>
      ))}
      <div className="mt-1 flex flex-wrap gap-1">
        <button type="button" className={btn} disabled={t.tracks.length >= 40 || !objects.length} onClick={() => onChange({ tracks: [...t.tracks, { objectId: objects[0]!.id, property: "rotationY", keys: [{ t: 0, value: 0, ease: "in-out" }, { t: t.duration, value: 90, ease: "in-out" }] }] })}>Add track</button>
        <button type="button" className={btn} onClick={onDelete}>Delete timeline</button>
      </div>
    </details>
  );
}
