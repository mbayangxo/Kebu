"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  MATERIAL_KEYS,
  objectPoseAtTime,
  parseImmersiveSpace,
  pruneSpace,
  PRIMITIVE_TYPES,
  SPACE_PRESETS,
  TIMES_OF_DAY,
  type ImmersiveSpace,
  type MaterialKey,
  type ObjectKeyframe,
  type SpaceAnnex,
  type SpaceCharacter,
  type SpaceObject,
} from "@/lib/create/immersive-space";
import { annexStopCamera } from "@/lib/create/space-rooms";
import { HOME_WORLD_ID, MAX_CONNECTED_WORLDS } from "@/lib/create/space-worlds";
import { SpaceInteractionEditor } from "@/app/components/create/space-interaction-editor";
import { SpaceLibraryPanel } from "@/app/components/create/space-library-panel";
import { readSpaceDraft, saveSpaceDraft, type ProductDraftScope } from "@/lib/studio/product-draft";
import { readSpaceCloudDraft, saveSpaceCloudDraft } from "@/lib/studio/product-cloud-draft";
import { ModelVertexEditor } from "@/app/components/create/model-vertex-editor";

/** Screen objects customers can place, with a sensible size and height. */
const SCREEN_ADD: { type: SpaceObject["type"]; label: string; size?: SpaceObject["size"]; y: number }[] = [
  { type: "television", label: "Television", y: 0.5 },
  { type: "phone", label: "Phone", y: 0.76 },
  { type: "laptop", label: "Laptop", y: 0.76 },
  { type: "frame", label: "Frame", size: [0.8, 1, 0.04], y: 0 },
  { type: "billboard", label: "Billboard", size: [2.6, 1.3, 0.2], y: 0 },
  { type: "cinema-screen", label: "Cinema screen", size: [4.4, 2.2, 0.1], y: 0 },
];

/** Mirrors the schema's own modelUrl rule exactly — an https:// link or a same-site path, never a bare relative string. */
function isValidModelUrl(u: string): boolean {
  return u.startsWith("https://") || (u.startsWith("/") && !u.startsWith("//"));
}

/** Mirrors the schema's own audioUrlSchema rule exactly — adds data:audio/ to the modelUrl rule, for a small inline sound. */
function isValidAudioUrl(u: string): boolean {
  return isValidModelUrl(u) || u.startsWith("data:audio/");
}

const MATERIAL_LABEL: Record<MaterialKey, string> = {
  shell: "Walls", trim: "Trim", floor: "Floor", upholstery: "Upholstery", accent: "Accent fabric",
  wood: "Wood", metal: "Metal", light: "Light colour",
};
const PRESET_LABEL: Record<keyof typeof SPACE_PRESETS, string> = { aircraft: "Private aircraft cabin", restaurant: "Restaurant dining room", screening: "Screening room with vintage TV", gallery: "Media gallery · cinema, phone, laptop, frames, billboard", courtyard: "Open courtyard", building: "Small building with a front courtyard" };

/** Every easing curve the shared motion core offers for an object keyframe, plain-language labelled. */
const EASING_LABEL: Record<ObjectKeyframe["easing"], string> = {
  linear: "Linear", ease_in: "Ease in", ease_out: "Ease out", ease_in_out: "Ease in/out", smooth: "Smooth", hold: "Hold (snap)",
};
const EASING_OPTIONS = Object.keys(EASING_LABEL) as ObjectKeyframe["easing"][];

/**
 * A visual, draggable timeline for an object's own keyframe `animation`:
 * each keyframe is a handle positioned by its real `timeMs` (dragging it
 * retimes that exact keyframe — the same field the numeric "ms" input
 * below edits, just by position instead of by typing a number), plus an
 * independent scrubber handle that previews the object's genuinely
 * interpolated pose at any point via the real, already-tested
 * `objectPoseAtTime` — not a fake/decorative readout. A separate,
 * self-contained component (not inlined in the object `.map` below) so it
 * can hold its own drag/scrub state without any hook-order issue.
 *
 * Honest limit, named rather than silently left out: scrubbing shows the
 * computed pose as numbers here; it does not (yet) move the live object in
 * the 3D canvas while dragging, which would need a temporary pose-override
 * channel threaded through Builder's own page (shared, central Builder
 * infrastructure this batch deliberately avoids touching, to stay clear of
 * other concurrent Builder work) rather than anything in this file alone.
 */
function ObjectAnimationTimeline({ o, set }: { o: SpaceObject; set: (patch: Partial<SpaceObject>) => void }) {
  const list = o.animation ?? [];
  const trackRef = useRef<HTMLDivElement>(null);
  const [scrubMs, setScrubMs] = useState(0);
  const [dragging, setDragging] = useState<number | "scrub" | null>(null);
  if (list.length < 2) return null; // nothing to usefully scrub/retime with fewer than 2 keyframes

  const duration = Math.max(1, ...list.map((k) => k.timeMs));
  const msFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const pct = rect.width > 0 ? Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) : 0;
    return Math.round((pct * duration) / 50) * 50; // snap to 50ms — fine enough to feel precise, coarse enough to land cleanly
  };
  const onTrackMove = (e: ReactPointerEvent) => {
    if (dragging === null) return;
    const ms = Math.max(0, Math.min(60_000, msFromClientX(e.clientX)));
    if (dragging === "scrub") setScrubMs(ms);
    else set({ animation: list.map((k, i) => (i === dragging ? { ...k, timeMs: ms } : k)) });
  };
  const endDrag = () => setDragging(null);
  const startDrag = (which: number | "scrub") => (e: ReactPointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(which);
  };
  const pose = objectPoseAtTime(o, scrubMs);

  return (
    <div className="space-y-1 rounded border p-1.5">
      <p className="opacity-70">Timeline — drag a keyframe to retime it, or drag the scrubber below the track to preview the pose at any point.</p>
      {/*
        The scrubber lives INSIDE this same positioned track as the keyframe
        handles (not as a separate sibling element below it), so both share
        exactly the same coordinate system for their `left: %` positioning —
        there is only one bounding box to measure a drag against, for the
        author's pointer and for a test alike.
      */}
      <div ref={trackRef} data-testid={`${o.id}-timeline-track`} className="relative h-9 rounded border border-current/40" style={{ touchAction: "none" }}
        onPointerMove={onTrackMove} onPointerUp={endDrag} onPointerCancel={endDrag}>
        {list.map((k, ki) => (
          <button key={ki} type="button" aria-label={`${o.id} timeline keyframe ${ki + 1}`} title={`#${ki + 1} · ${k.timeMs}ms`}
            className="absolute top-1/4 h-3 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rounded-full border-2 border-current bg-current"
            style={{ left: `${Math.min(100, (k.timeMs / duration) * 100)}%` }}
            onPointerDown={startDrag(ki)} />
        ))}
        <button type="button" aria-label={`${o.id} timeline scrubber`} title={`Scrub: ${scrubMs}ms`}
          className="absolute top-3/4 h-3 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize rotate-45 border-2 border-current bg-current"
          style={{ left: `${Math.min(100, (scrubMs / duration) * 100)}%` }}
          onPointerDown={startDrag("scrub")} />
      </div>
      <p className="text-[10px] opacity-70">Scrub {(scrubMs / 1000).toFixed(2)}s: x {pose.position[0].toFixed(2)} y {pose.position[1].toFixed(2)} z {pose.position[2].toFixed(2)} · {Math.round(pose.rotationY)}°</p>
    </div>
  );
}

/**
 * Bakes a real, seamlessly-looping `animation` onto an object — the fastest
 * path an ordinary user has to real object motion, without hand-authoring
 * keyframe JSON (the same shape "preset bakes real keyframes" approach as
 * `applyCameraMove`/`applyAudioReactivePreset` for video, before either had
 * a full keyframe-by-keyframe editor). A swing/drift needs the loop's last
 * keyframe to match its first so it repeats without a snap; a full spin
 * doesn't (0° and 360° are the same angle already).
 */
const OBJECT_ANIMATION_PRESETS: Record<string, (o: SpaceObject) => NonNullable<SpaceObject["animation"]>> = {
  Swing: (o) => [
    { timeMs: 0, rotationY: o.rotationY - 15, easing: "ease_in_out" },
    { timeMs: 1000, rotationY: o.rotationY + 15, easing: "ease_in_out" },
    { timeMs: 2000, rotationY: o.rotationY - 15, easing: "ease_in_out" },
  ],
  Spin: (o) => [
    { timeMs: 0, rotationY: o.rotationY, easing: "linear" },
    { timeMs: 4000, rotationY: o.rotationY + 360, easing: "linear" },
  ],
  Drift: (o) => [
    { timeMs: 0, position: o.position, easing: "ease_in_out" },
    { timeMs: 1500, position: [o.position[0], o.position[1] + 0.12, o.position[2]], easing: "ease_in_out" },
    { timeMs: 3000, position: o.position, easing: "ease_in_out" },
  ],
};

function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * Builder / Studio inspector for a 3D space section. Every control edits the
 * saved spec — layout generators, PBR materials, time of day, lighting,
 * chapters (stops) and extra primitives. Cameras are set by framing the shot
 * in the live preview and pressing "Use this view". Exports GLB for Blender
 * and JSON for reuse in another site.
 */
export function ImmersiveSpaceInspector({ value, onChange, projectId, scope }: { value: unknown; onChange: (space: ImmersiveSpace) => void; projectId?: string; scope?: ProductDraftScope | null }) {
  const parsed = parseImmersiveSpace(value ?? SPACE_PRESETS.restaurant());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const revision = useRef<{ scope: string; value: number } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // Material and part (node) names an imported model's own GLB/glTF
  // actually defines, read on demand per object id (this editor has no live
  // 3D view of its own to read them back from automatically — the preview
  // pane is a separate component, so it asks the file itself, the same way
  // the "Download GLB" export button already does a one-off three.js
  // operation inline here). One fetch+parse serves the Materials, Parts and
  // Animation clips sections together, rather than loading the same file
  // three times.
  const [modelInfo, setModelInfo] = useState<Record<string, { materials: string[]; parts: string[]; clips: string[]; clipDurations: number[]; morphTargets: string[] } | undefined>>({});
  const [loadingModelInfoFor, setLoadingModelInfoFor] = useState<string | null>(null);
  const loadModelInfo = async (objectId: string, modelUrl: string) => {
    setLoadingModelInfoFor(objectId);
    try {
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const { fetchModel } = await import("@/lib/create/model-camera");
      const data = await fetchModel(modelUrl, new AbortController().signal);
      const base = modelUrl.split(/[?#]/)[0].replace(/[^/]*$/, "");
      const gltf = await new GLTFLoader().parseAsync(data, base);
      const materials = new Set<string>();
      const parts = new Set<string>();
      const morphTargets = new Set<string>();
      gltf.scene.traverse((node: unknown) => {
        const n = node as { name?: string; isMesh?: boolean; material?: { name?: string } | { name?: string }[]; morphTargetDictionary?: Record<string, number> };
        if (n !== gltf.scene && n.name) parts.add(n.name);
        if (!n.isMesh) return;
        for (const mat of Array.isArray(n.material) ? n.material : [n.material]) if (mat?.name) materials.add(mat.name);
        for (const name of Object.keys(n.morphTargetDictionary ?? {})) morphTargets.add(name);
      });
      const animClips = (gltf.animations as { name?: string; duration?: number }[]).slice(0, 64);
      const clips = animClips.map((c, i) => c.name || `Animation ${i + 1}`);
      const clipDurations = animClips.map((c) => (Number.isFinite(c.duration) && (c.duration ?? 0) > 0 ? c.duration! : 1));
      setModelInfo((prev) => ({ ...prev, [objectId]: { materials: [...materials], parts: [...parts], clips, clipDurations, morphTargets: [...morphTargets] } }));
    } catch {
      setModelInfo((prev) => ({ ...prev, [objectId]: { materials: [], parts: [], clips: [], clipDurations: [], morphTargets: [] } }));
    } finally {
      setLoadingModelInfoFor(null);
    }
  };
  const field = "w-full rounded border border-black/20 bg-white px-2 py-1.5 text-xs text-black";
  if (!parsed.ok) {
    return (
      <div className="space-y-2 text-xs">
        <p role="alert">This saved space needs review: {parsed.error}</p>
        <button type="button" className="rounded border px-2 py-1" onClick={() => onChange(SPACE_PRESETS.restaurant())}>Start again from a preset</button>
      </div>
    );
  }
  const space = parsed.space;
  /** Apply an edit only if the result is still a valid space; otherwise explain why. */
  const commit = (next: ImmersiveSpace) => {
    const check = parseImmersiveSpace(next);
    if (!check.ok) return setError(check.error);
    setError(null);
    onChange(check.space);
  };
  async function cloud(action: "save" | "open", current: ImmersiveSpace, owner: ProductDraftScope) {
    setBusy(true);
    setNotice("");
    const key = JSON.stringify([owner.userId, owner.businessId]);
    try {
      if (action === "save") {
        const expected = revision.current?.scope === key ? revision.current.value : null;
        const next = await saveSpaceCloudDraft(owner, JSON.stringify(current), expected);
        if (next === null) return setNotice("A cloud draft already exists or changed. Save a device copy and open the cloud draft before replacing it.");
        revision.current = { scope: key, value: next };
        setNotice("Environment saved to your Kebu workspace.");
        return;
      }
      const saved = await readSpaceCloudDraft(owner);
      if (!saved) return setNotice("No environment saved in this workspace.");
      const result = parseImmersiveSpace(JSON.parse(saved.draft));
      if (!result.ok) return setNotice(result.error);
      if (!window.confirm("Replace the current environment with “" + result.space.name + "” from your workspace?")) return;
      commit(result.space);
      revision.current = { scope: key, value: saved.revision };
      setNotice("Opened the workspace environment.");
    } catch {
      setNotice("Cloud access failed. Keep a device copy or export JSON before retrying.");
    } finally {
      setBusy(false);
    }
  }
  const layout = space.layout;
  const setLayout = (patch: Record<string, unknown>) => commit({ ...space, layout: { ...layout, ...patch } as ImmersiveSpace["layout"] });
  const num = (label: string, v: number, min: number, max: number, step: number, set: (n: number) => void) => (
    <label key={label} className="block text-xs">{label} · {v}
      <input className="w-full" type="range" min={min} max={max} step={step} value={v} aria-label={label} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );

  return (
    <div className="space-y-4 text-xs" data-testid="space-inspector">
      {scope && <fieldset disabled={busy} className="space-y-2 rounded-lg border p-3">
        <legend className="font-semibold">Studio environment drafts</legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded bg-stone-900 px-3 py-2 text-white" onClick={async () => {
            setBusy(true);
            setNotice("");
            try {
              const previous = await readSpaceDraft(scope);
              if (previous && previous !== JSON.stringify(space) && !window.confirm("Replace the saved environment on this device?")) return;
              await saveSpaceDraft(scope, JSON.stringify(space));
              setNotice("Saved “" + space.name + "” on this device.");
            } catch { setNotice("Could not save here. Export a JSON copy below."); }
            finally { setBusy(false); }
          }}>Save to Studio</button>
          <button type="button" className="rounded border px-3 py-2" onClick={async () => {
            setBusy(true);
            setNotice("");
            try {
              const draft = await readSpaceDraft(scope);
              if (!draft) return setNotice("No environment saved here for this workspace.");
              const result = parseImmersiveSpace(JSON.parse(draft));
              if (!result.ok) return setNotice(result.error);
              if (!window.confirm("Replace the current environment with “" + result.space.name + "”?")) return;
              commit(result.space);
              setNotice("Opened the saved environment.");
            } catch { setNotice("Could not open this draft. Try importing a JSON copy below."); }
            finally { setBusy(false); }
          }}>Open Studio draft</button>
        </div>
        <p>Device drafts stay in this browser. Cloud drafts follow your account and workspace.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded border px-3 py-2" onClick={() => cloud("save", space, scope)}>Save environment to cloud</button>
          <button type="button" className="rounded border px-3 py-2" onClick={() => cloud("open", space, scope)}>Open cloud environment</button>
        </div>
        {notice && <p role="status">{notice}</p>}
      </fieldset>}
      <label className="block">Start from
        <select className={field} aria-label="Space preset" value="" onChange={(e) => {
          const id = e.target.value as keyof typeof SPACE_PRESETS;
          if (id && window.confirm("Replace this space with the preset? Your current edits will be replaced.")) commit(SPACE_PRESETS[id]());
        }}>
          <option value="">Choose a preset…</option>
          {Object.keys(SPACE_PRESETS).map((id) => <option key={id} value={id}>{PRESET_LABEL[id as keyof typeof SPACE_PRESETS]}</option>)}
        </select>
      </label>
      <label className="block">Name<input className={field} aria-label="Space name" maxLength={80} value={space.name} onChange={(e) => commit({ ...space, name: e.target.value || " " })} /></label>
      <label className="block">Environment
        <select className={field} aria-label="Environment" value={space.shell.kind} onChange={(e) => {
          const kind = e.target.value as ImmersiveSpace["shell"]["kind"];
          const annexes = kind === "building"
            ? (space.annexes ?? []).filter((annex) => annex.attach !== "north")
            : kind === "box" ? space.annexes : undefined;
          const layout = kind === "fuselage"
            ? (space.layout.kind === "aircraft" ? space.layout : { kind: "aircraft" as const, rows: 2, rowPitch: 1.4, windowsPerSide: 4, facing: "aft" as const, consoles: true, door: true })
            : (space.layout.kind === "room" ? space.layout : { kind: "room" as const, tableRows: 0, tableCols: 0, chairsPerTable: 0, pendants: false, windowsOnBackWall: 0, counter: false });
          commit({ ...space, shell: { ...space.shell, kind }, layout, annexes: annexes?.length ? annexes : undefined });
        }}>
          <option value="box">Room</option>
          <option value="building">Building</option>
          <option value="outdoor">Outdoor</option>
          <option value="fuselage">Aircraft cabin</option>
        </select>
      </label>
      {space.shell.kind === "building" ? <p className="opacity-70">The front wall opens onto an outdoor courtyard. A visitor can walk out and come back in.</p> : null}
      {space.shell.kind === "outdoor" ? <p className="opacity-70">Open ground with sky. Walk the plot. There are no walls.</p> : null}

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Layout</legend>
        {layout.kind === "aircraft" ? <>
          {num("Seat rows", layout.rows, 1, 8, 1, (rows) => setLayout({ rows }))}
          {num("Row spacing (m)", layout.rowPitch, 1, 2.6, 0.1, (rowPitch) => setLayout({ rowPitch }))}
          {num("Windows per side", layout.windowsPerSide, 0, 12, 1, (windowsPerSide) => setLayout({ windowsPerSide }))}
          <label className="block">Seats face<select className={field} aria-label="Seats face" value={layout.facing} onChange={(e) => setLayout({ facing: e.target.value })}><option value="aft">The entrance (club)</option><option value="forward">The front</option></select></label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={layout.consoles} onChange={(e) => setLayout({ consoles: e.target.checked })} />Side consoles</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={layout.door} onChange={(e) => setLayout({ door: e.target.checked })} />Cabin door</label>
        </> : <>
          {num("Table rows", layout.tableRows, 0, 6, 1, (tableRows) => setLayout({ tableRows }))}
          {num("Table columns", layout.tableCols, 0, 6, 1, (tableCols) => setLayout({ tableCols }))}
          {num("Chairs per table", layout.chairsPerTable, 0, 4, 1, (chairsPerTable) => setLayout({ chairsPerTable }))}
          {num("Windows", layout.windowsOnBackWall, 0, 8, 1, (windowsOnBackWall) => setLayout({ windowsOnBackWall }))}
          <label className="flex items-center gap-2"><input type="checkbox" checked={layout.pendants} onChange={(e) => setLayout({ pendants: e.target.checked })} />Pendant lights</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={layout.counter} onChange={(e) => setLayout({ counter: e.target.checked })} />Counter</label>
        </>}
        {num(space.shell.kind === "outdoor" ? "Plot length (m)" : "Length (m)", space.shell.length, 3, 40, 0.5, (length) => commit({ ...space, shell: { ...space.shell, length } }))}
        {num(space.shell.kind === "outdoor" ? "Plot width (m)" : "Width (m)", space.shell.width, 2, 30, 0.1, (width) => commit({ ...space, shell: { ...space.shell, width } }))}
      </fieldset>

      {space.shell.kind === "box" || space.shell.kind === "building" ? (
      <fieldset className="space-y-2 rounded border p-2">
        <legend>Adjoining rooms</legend>
        <p className="opacity-70">{space.shell.kind === "building" ? "Add a connected room on the back or a side wall. The front wall stays the door to the courtyard." : "Add a connected room through a doorway. A visitor can walk from one room into the next."}</p>
        {(space.annexes ?? []).map((annex, n) => {
          const set = (patch: Partial<SpaceAnnex>) => commit({ ...space, annexes: (space.annexes ?? []).map((a, k) => (k === n ? { ...a, ...patch } : a)) });
          return (
            <div key={annex.id} className="space-y-1 rounded border p-2">
              <label className="block">Name<input className={field} aria-label={`${annex.id} name`} maxLength={60} value={annex.name} onChange={(e) => set({ name: e.target.value || " " })} /></label>
              <label className="block">Wall<select className={field} aria-label={`${annex.id} wall`} value={annex.attach} onChange={(e) => set({ attach: e.target.value as SpaceAnnex["attach"] })}>
                {space.shell.kind === "building" ? null : <option value="north">Front wall</option>}
                <option value="south">Back wall</option>
                <option value="west">Left wall</option>
                <option value="east">Right wall</option>
              </select></label>
              {num(`${annex.id} length`, annex.length, 3, 24, 0.5, (length) => set({ length }))}
              {num(`${annex.id} width`, annex.width, 2, 20, 0.1, (width) => set({ width }))}
              {num(`${annex.id} doorway width`, annex.doorwayWidth, 0.8, 4, 0.1, (doorwayWidth) => set({ doorwayWidth }))}
              <button type="button" className="rounded border px-2 py-1" disabled={space.stops.length >= 12} onClick={() => {
                let k = space.stops.length + 1;
                while (space.stops.some((s) => s.id === `chapter-${k}`)) k++;
                commit({
                  ...space,
                  stops: [...space.stops, { id: `chapter-${k}`, title: annex.name.slice(0, 40), heading: annex.name.slice(0, 80), body: "", camera: annexStopCamera(space.shell, annex) }],
                });
              }}>Add chapter in this room</button>
              <button type="button" className="rounded border px-2 py-1" onClick={() => commit({ ...space, annexes: (space.annexes ?? []).filter((_, k) => k !== n) })}>Remove room</button>
            </div>
          );
        })}
        <button type="button" className="rounded border px-2 py-1" disabled={(space.annexes ?? []).length >= 4} onClick={() => {
          const list = space.annexes ?? [];
          const used = new Set(list.map((a) => a.attach));
          const walls: SpaceAnnex["attach"][] = space.shell.kind === "building" ? ["south", "west", "east"] : ["north", "south", "west", "east"];
          const wall = walls.find((w) => !used.has(w));
          if (!wall) return;
          let k = list.length + 1;
          while (list.some((a) => a.id === `room-${k}`) || space.objects.some((o) => o.id === `room-${k}`) || (space.characters ?? []).some((c) => c.id === `room-${k}`)) k++;
          const span = wall === "north" || wall === "south" ? space.shell.width : space.shell.length;
          commit({
            ...space,
            annexes: [...list, { id: `room-${k}`, name: `Room ${k}`, attach: wall, length: 6, width: Math.min(6, span), height: space.shell.height, doorwayWidth: 1.4, doorwayHeight: 2.2 }],
          });
        }}>Add adjoining room</button>
      </fieldset>
      ) : null}

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Connected spaces</legend>
        <p className="opacity-70">Save another room on this space. A visitor can enter it, then return with “{HOME_WORLD_ID}”.</p>
        {Object.entries(space.worlds ?? {}).map(([id, world]) => (
          <div key={id} className="flex items-center justify-between gap-2 rounded border p-2">
            <span>{world.name} · {id}</span>
            <button type="button" className="rounded border px-2 py-1" onClick={() => {
              const next = { ...(space.worlds ?? {}) };
              delete next[id];
              commit({ ...space, worlds: Object.keys(next).length ? next : undefined });
            }}>Remove space</button>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {(Object.keys(SPACE_PRESETS) as (keyof typeof SPACE_PRESETS)[]).map((preset) => (
            <button key={preset} type="button" className="rounded border px-2 py-1" disabled={Object.keys(space.worlds ?? {}).length >= MAX_CONNECTED_WORLDS || Boolean(space.worlds?.[preset])} onClick={() => {
              const { worlds: _unusedWorlds, ...saved } = SPACE_PRESETS[preset]();
              void _unusedWorlds;
              commit({ ...space, worlds: { ...(space.worlds ?? {}), [preset]: saved } });
            }}>Add {PRESET_LABEL[preset]}</button>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Light</legend>
        <label className="block">Time of day<select className={field} aria-label="Time of day" value={space.time} onChange={(e) => commit({ ...space, time: e.target.value as ImmersiveSpace["time"] })}>
          {TIMES_OF_DAY.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        {num("Interior lights", space.lighting.interior, 0, 3, 0.1, (interior) => commit({ ...space, lighting: { ...space.lighting, interior } }))}
        {num("Daylight", space.lighting.daylight, 0, 3, 0.1, (daylight) => commit({ ...space, lighting: { ...space.lighting, daylight } }))}
        {num("Sun direction (degrees)", space.lighting.sunDirection ?? -80, -180, 180, 1, (sunDirection) => commit({ ...space, lighting: { ...space.lighting, sunDirection } }))}
        {num("Sun elevation (degrees)", space.lighting.sunElevation ?? 35, 5, 85, 1, (sunElevation) => commit({ ...space, lighting: { ...space.lighting, sunElevation } }))}
        {num("Exposure", space.lighting.exposure, 0.3, 2.5, 0.05, (exposure) => commit({ ...space, lighting: { ...space.lighting, exposure } }))}
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Materials</legend>
        {MATERIAL_KEYS.map((key) => {
          const m = space.materials[key]!;
          const set = (patch: Partial<typeof m>) => commit({ ...space, materials: { ...space.materials, [key]: { ...m, ...patch } } });
          return (
            <div key={key} className="grid grid-cols-[auto_1fr] items-center gap-2">
              <input type="color" aria-label={`${MATERIAL_LABEL[key]} colour`} value={m.color} onChange={(e) => set({ color: e.target.value })} />
              <label>{MATERIAL_LABEL[key]} · shine {Math.round((1 - m.roughness) * 100)}%
                <input className="w-full" type="range" min={0} max={1} step={0.05} value={1 - m.roughness} aria-label={`${MATERIAL_LABEL[key]} shine`} onChange={(e) => set({ roughness: Math.round((1 - Number(e.target.value)) * 100) / 100 })} />
              </label>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Chapters</legend>
        <p className="opacity-70">To set a chapter’s camera, open it in the preview, frame the shot and press “Use this view”.</p>
        {space.stops.map((s, n) => {
          const set = (patch: Partial<typeof s>) => commit({ ...space, stops: space.stops.map((x, k) => (k === n ? { ...x, ...patch } : x)) });
          return (
            <details key={s.id} className="rounded border p-2" open={n === 0}>
              <summary>{n + 1}. {s.title}</summary>
              <div className="mt-2 space-y-2">
                <label className="block">Menu label<input className={field} aria-label={`Chapter ${n + 1} menu label`} maxLength={40} value={s.title} onChange={(e) => set({ title: e.target.value || " " })} /></label>
                <label className="block">Heading<input className={field} aria-label={`Chapter ${n + 1} heading`} maxLength={80} value={s.heading} onChange={(e) => set({ heading: e.target.value || " " })} /></label>
                <label className="block">Text<textarea className={field} aria-label={`Chapter ${n + 1} text`} maxLength={400} value={s.body} onChange={(e) => set({ body: e.target.value })} /></label>
                <label className="block">Link (https)<input className={field} aria-label={`Chapter ${n + 1} link`} defaultValue={s.link?.href ?? ""} placeholder="https://"
                  onBlur={(e) => { const href = e.target.value.trim(); set({ link: href ? { label: s.link?.label ?? "Open", href } : undefined }); }} /></label>
                {s.link ? <label className="block">Link label<input className={field} aria-label={`Chapter ${n + 1} link label`} maxLength={60} value={s.link.label} onChange={(e) => set({ link: { ...s.link!, label: e.target.value || "Open" } })} /></label> : null}
                <div className="flex gap-2">
                  <button type="button" className="rounded border px-2 py-1" disabled={n === 0} onClick={() => { const next = [...space.stops]; [next[n - 1], next[n]] = [next[n]!, next[n - 1]!]; commit({ ...space, stops: next }); }}>Move up</button>
                  <button type="button" className="rounded border px-2 py-1" disabled={space.stops.length === 1} onClick={() => commit({ ...space, stops: space.stops.filter((_, k) => k !== n) })}>Remove</button>
                </div>
              </div>
            </details>
          );
        })}
        <button type="button" className="rounded border px-2 py-1" disabled={space.stops.length >= 12} onClick={() => {
          const last = space.stops[space.stops.length - 1]!;
          let k = space.stops.length + 1;
          while (space.stops.some((s) => s.id === `chapter-${k}`)) k++;
          commit({ ...space, stops: [...space.stops, { id: `chapter-${k}`, title: `Chapter ${k}`, heading: `Chapter ${k}`, body: "", camera: last.camera }] });
        }}>Add chapter</button>
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Your objects</legend>
        {space.objects.map((o, n) => {
          const set = (patch: Partial<SpaceObject>) => commit({ ...space, objects: space.objects.map((x, k) => (k === n ? { ...x, ...patch } : x)) });
          return (
            <div key={o.id} className="space-y-1 rounded border p-2">
              <p className="font-semibold">{o.type} · {o.id}</p>
              <div className="grid grid-cols-3 gap-1">
                {(["x", "y", "z"] as const).map((axis, a) => (
                  <label key={axis}>{axis}<input className={field} type="number" step={0.1} aria-label={`${o.id} ${axis}`} value={o.position[a]}
                    onChange={(e) => { const p = [...o.position] as SpaceObject["position"]; p[a] = Number(e.target.value) || 0; set({ position: p }); }} /></label>
                ))}
              </div>
              <label className="block">Turn (°)<input className={field} type="number" step={15} aria-label={`${o.id} turn`} value={o.rotationY}
                onChange={(e) => set({ rotationY: Number(e.target.value) || 0 })} /></label>
              {o.type === "model" ? (
                <>
                  <label className="block">3D model URL (.glb/.gltf)<input className={field} type="url" aria-label={`${o.id} model URL`} defaultValue={o.modelUrl ?? ""} placeholder="https://"
                    onBlur={(e) => { const url = e.target.value.trim(); if (url && isValidModelUrl(url)) set({ modelUrl: url }); else e.target.value = o.modelUrl ?? ""; }} /></label>
                  <label className="block">Size × <input className={field} type="number" min={0.05} max={20} step={0.1} aria-label={`${o.id} scale`} value={o.scale ?? 1}
                    onChange={(e) => { const v = Number(e.target.value); set({ scale: Number.isFinite(v) && v > 0 ? v : 1 }); }} /></label>
                  <div className="space-y-1 rounded border p-1.5">
                    <p className="opacity-70">Materials, parts and animation, by the model file's own names. Not vertex/geometry editing — this tints a surface, hides a part or plays an authored clip exactly as the file defined it, it never reshapes or moves the mesh.</p>
                    <button type="button" className="rounded border px-2 py-1" disabled={!o.modelUrl || loadingModelInfoFor === o.id}
                      onClick={() => o.modelUrl && loadModelInfo(o.id, o.modelUrl)}>{loadingModelInfoFor === o.id ? "Reading the model…" : "Read material, part & animation names"}</button>
                    {modelInfo[o.id] && modelInfo[o.id]!.materials.length === 0 ? <p role="status">No named materials were found in this file.</p> : null}
                    {(modelInfo[o.id]?.materials ?? []).map((name) => {
                      const ov = o.materialOverrides?.[name];
                      const setOv = (patch: { color?: string; roughness?: number | null; metalness?: number | null } | null) => {
                        const next = { ...(o.materialOverrides ?? {}) };
                        if (patch === null) {
                          delete next[name];
                        } else {
                          const merged = { ...next[name] };
                          if ("color" in patch) merged.color = patch.color;
                          if ("roughness" in patch) { if (patch.roughness == null) delete merged.roughness; else merged.roughness = patch.roughness; }
                          if ("metalness" in patch) { if (patch.metalness == null) delete merged.metalness; else merged.metalness = patch.metalness; }
                          if (Object.keys(merged).length) next[name] = merged;
                          else delete next[name];
                        }
                        set({ materialOverrides: Object.keys(next).length ? next : undefined });
                      };
                      return (
                        <div key={name} className="grid grid-cols-[1fr_auto_auto_auto_auto] items-center gap-1">
                          <span className="truncate" title={name}>{name}</span>
                          <input type="color" aria-label={`${o.id} ${name} colour`} value={ov?.color ?? "#ffffff"} onChange={(e) => setOv({ color: e.target.value })} />
                          <label className="text-[10px]">Rough<input className="w-12" type="number" min={0} max={1} step={0.05} aria-label={`${o.id} ${name} roughness`}
                            value={ov?.roughness ?? ""} placeholder="—" onChange={(e) => setOv({ roughness: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                          <label className="text-[10px]">Metal<input className="w-12" type="number" min={0} max={1} step={0.05} aria-label={`${o.id} ${name} metalness`}
                            value={ov?.metalness ?? ""} placeholder="—" onChange={(e) => setOv({ metalness: e.target.value === "" ? null : Number(e.target.value) })} /></label>
                          {ov ? <button type="button" className="rounded border px-1" aria-label={`Reset ${name}`} onClick={() => setOv(null)}>Reset</button> : <span />}
                        </div>
                      );
                    })}
                    {modelInfo[o.id] && modelInfo[o.id]!.parts.length === 0 ? <p role="status">No named parts were found in this file.</p> : null}
                    {(modelInfo[o.id]?.parts ?? []).map((name) => {
                      const shown = !(o.hiddenParts ?? []).includes(name);
                      const toggle = () => {
                        const hidden = new Set(o.hiddenParts ?? []);
                        if (shown) hidden.add(name);
                        else hidden.delete(name);
                        set({ hiddenParts: hidden.size ? [...hidden] : undefined });
                      };
                      return (
                        <label key={name} className="flex items-center gap-1">
                          <input type="checkbox" aria-label={`Show ${name}`} checked={shown} onChange={toggle} />
                          <span className="truncate" title={name}>{name}</span>
                        </label>
                      );
                    })}
                    {modelInfo[o.id] && modelInfo[o.id]!.morphTargets.length === 0 ? <p role="status">No morph targets (blend shapes) were found in this file.</p> : null}
                    {(modelInfo[o.id]?.morphTargets ?? []).map((name) => {
                      const weight = o.morphTargets?.[name] ?? 0;
                      const setWeight = (v: number) => {
                        const next = { ...(o.morphTargets ?? {}) };
                        if (v <= 0) delete next[name];
                        else next[name] = Math.min(1, v);
                        set({ morphTargets: Object.keys(next).length ? next : undefined });
                      };
                      return (
                        <label key={name} className="flex items-center gap-1">
                          <span className="w-20 truncate" title={name}>{name}</span>
                          <input type="range" min={0} max={1} step={0.01} aria-label={`${o.id} ${name} weight`} value={weight} onChange={(e) => setWeight(Number(e.target.value))} />
                          <span className="w-8 text-right text-[10px]">{Math.round(weight * 100)}%</span>
                        </label>
                      );
                    })}
                    {modelInfo[o.id] ? (
                      modelInfo[o.id]!.clips.length === 0 ? (
                        <p role="status">No animation clips were found in this file (not a rigged model).</p>
                      ) : (
                        <label className="block">Animation<select className={field} aria-label={`${o.id} animation`} value={o.animationClip ?? ""}
                          onChange={(e) => set({ animationClip: e.target.value === "" ? undefined : Number(e.target.value), animationBlend: undefined, animationScrub: undefined })}>
                          <option value="">None</option>
                          {modelInfo[o.id]!.clips.map((name, i) => <option key={i} value={i}>{name}</option>)}
                        </select></label>
                      )
                    ) : null}
                    {modelInfo[o.id] && modelInfo[o.id]!.clips.length >= 2 && typeof o.animationClip === "number" ? (
                      <div className="space-y-1 rounded border p-1.5">
                        <p className="opacity-70">Blend in a second clip, layered on top by weight (both play together — not a crossfade when you change which clip is selected above).</p>
                        <label className="block">Second clip<select className={field} aria-label={`${o.id} blend clip`} value={o.animationBlend?.clip ?? ""}
                          onChange={(e) => set({ animationBlend: e.target.value === "" ? undefined : { clip: Number(e.target.value), weight: o.animationBlend?.weight ?? 0.5 } })}>
                          <option value="">None</option>
                          {modelInfo[o.id]!.clips.map((name, i) => <option key={i} value={i}>{name}</option>)}
                        </select></label>
                        {o.animationBlend ? (
                          <label className="block">Blend weight<input className={field} type="number" min={0} max={1} step={0.05} aria-label={`${o.id} blend weight`} value={o.animationBlend.weight}
                            onChange={(e) => { const v = Number(e.target.value); set({ animationBlend: { ...o.animationBlend!, weight: Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.5)) } }); }} /></label>
                        ) : null}
                      </div>
                    ) : null}
                    {typeof o.animationClip === "number" ? (
                      <div className="space-y-1 rounded border p-1.5">
                        <label className="flex items-center gap-1">
                          <input type="checkbox" aria-label={`${o.id} pause at a point`} checked={o.animationScrub !== undefined}
                            onChange={(e) => set({ animationScrub: e.target.checked ? 0 : undefined })} />
                          <span>Pause at an exact point, instead of looping</span>
                        </label>
                        {o.animationScrub !== undefined ? (
                          <label className="block">Seconds into the clip<input className={field} type="number" min={0} max={(modelInfo[o.id]?.clipDurations[o.animationClip] ?? 600)} step={0.05}
                            aria-label={`${o.id} scrub seconds`} value={o.animationScrub}
                            onChange={(e) => { const v = Number(e.target.value); set({ animationScrub: Math.max(0, Number.isFinite(v) ? v : 0) }); }} /></label>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {o.modelUrl ? (
                    // Keyed by the URL itself so changing it to a different
                    // file starts a fresh editor instead of reusing stale
                    // vertex groups read from the previous model.
                    <ModelVertexEditor key={o.modelUrl} modelUrl={o.modelUrl} vertexEdits={o.vertexEdits} onChange={(vertexEdits) => set({ vertexEdits })} />
                  ) : null}
                </>
              ) : (
                <label className="block">Material<select className={field} aria-label={`${o.id} material`} value={o.material ?? "accent"} onChange={(e) => set({ material: e.target.value as MaterialKey })}>
                  {MATERIAL_KEYS.map((k) => <option key={k} value={k}>{MATERIAL_LABEL[k]}</option>)}</select></label>
              )}
              {o.type === "box" || o.type === "sphere" || o.type === "cylinder" || o.type === "model" ? (
                <div className="space-y-1 rounded border p-1.5">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" aria-label={`${o.id} enable physics`} checked={Boolean(o.physics)}
                      onChange={(e) => set({ physics: e.target.checked ? { mass: 1 } : undefined })} />
                    <span>Physics (falls with real gravity and collides with the room and other physics objects)</span>
                  </label>
                  {o.physics ? (
                    <>
                      <div className="grid grid-cols-3 gap-1">
                        <label>Mass (kg)<input className={field} type="number" min={0} max={500} step={0.5} aria-label={`${o.id} physics mass`} value={o.physics.mass}
                          onChange={(e) => { const v = Number(e.target.value); set({ physics: { ...o.physics!, mass: Number.isFinite(v) && v >= 0 ? v : 0 } }); }} /></label>
                        <label>Bounciness<input className={field} type="number" min={0} max={1} step={0.05} placeholder="—" aria-label={`${o.id} physics restitution`} value={o.physics.restitution ?? ""}
                          onChange={(e) => set({ physics: { ...o.physics!, restitution: e.target.value === "" ? undefined : Number(e.target.value) } })} /></label>
                        <label>Friction<input className={field} type="number" min={0} max={1} step={0.05} placeholder="—" aria-label={`${o.id} physics friction`} value={o.physics.friction ?? ""}
                          onChange={(e) => set({ physics: { ...o.physics!, friction: e.target.value === "" ? undefined : Number(e.target.value) } })} /></label>
                      </div>
                      <p className="opacity-70">0 mass = static/immovable (other physics objects still collide with it). Bounciness/friction left blank use a sensible default.</p>
                      <label className="flex items-center gap-1">
                        <input type="checkbox" aria-label={`${o.id} tether to a point`} checked={Boolean(o.physics.tetherTo)}
                          disabled={o.physics.mass === 0}
                          onChange={(e) => set({ physics: { ...o.physics!, tetherTo: e.target.checked ? [o.position[0], o.position[1] + 1, o.position[2]] : undefined } })} />
                        <span>Tether to a point (hangs and swings instead of falling freely)</span>
                      </label>
                      {o.physics.tetherTo ? (
                        <div className="grid grid-cols-3 gap-1">
                          {(["x", "y", "z"] as const).map((axis, a) => (
                            <label key={axis}>Anchor {axis}<input className={field} type="number" step={0.1} aria-label={`${o.id} tether ${axis}`} value={o.physics!.tetherTo![a]}
                              onChange={(e) => { const t = [...o.physics!.tetherTo!] as [number, number, number]; t[a] = Number(e.target.value) || 0; set({ physics: { ...o.physics!, tetherTo: t } }); }} /></label>
                          ))}
                        </div>
                      ) : null}
                      {o.animation?.length ? <p role="status">Physics is on, so the "Animate" preset below is ignored — physics owns this object's position while it's enabled.</p> : null}
                    </>
                  ) : null}
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-1">
                <span className="opacity-70">Animate:</span>
                {Object.keys(OBJECT_ANIMATION_PRESETS).map((name) => (
                  <button key={name} type="button" aria-pressed={Boolean(o.animation?.length)} disabled={Boolean(o.physics)}
                    className="rounded border px-2 py-1" onClick={() => set({ animation: OBJECT_ANIMATION_PRESETS[name]!(o) })}>{name}</button>
                ))}
                {o.animation?.length ? <button type="button" className="rounded border px-2 py-1" disabled={Boolean(o.physics)} onClick={() => set({ animation: undefined })}>Stop</button> : null}
              </div>
              {(["sphere", "box", "cylinder", "model"] as const).includes(o.type as "sphere" | "box" | "cylinder" | "model") ? (
                <div className="space-y-1 rounded border p-1.5">
                  <label className="flex gap-2">
                    <input type="checkbox" aria-label={`${o.id} drop`} checked={!!o.drop}
                      onChange={(e) => set({ drop: e.target.checked ? { height: 0.8, restitution: 0.55, delay: 0 } : undefined })} />
                    Drop onto the room
                  </label>
                  {o.drop ? (
                    <>
                      <label className="flex gap-2 text-[10px]">
                        <input type="checkbox" aria-label={`${o.id} drop collide`} checked={!!o.drop.collide}
                          onChange={(e) => set({ drop: { ...o.drop!, collide: e.target.checked } })} />
                        Land on real furniture beneath it
                      </label>
                      <label className="block text-[10px]">Drop height (m)<input className={field} type="number" min={0.05} max={8} step={0.05} aria-label={`${o.id} drop height`} value={o.drop.height}
                        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ drop: { ...o.drop!, height: v } }); }} /></label>
                      <label className="block text-[10px]">Bounce<input className={field} type="number" min={0} max={0.9} step={0.05} aria-label={`${o.id} drop bounce`} value={o.drop.restitution}
                        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ drop: { ...o.drop!, restitution: v } }); }} /></label>
                      <label className="block text-[10px]">Delay (s)<input className={field} type="number" min={0} max={20} step={0.1} aria-label={`${o.id} drop delay`} value={o.drop.delay}
                        onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) set({ drop: { ...o.drop!, delay: v } }); }} /></label>
                    </>
                  ) : null}
                </div>
              ) : null}
              <div className="space-y-1 rounded border p-1.5">
                <label className="flex items-center gap-1">
                  <input type="checkbox" aria-label={`${o.id} enable audio`} checked={Boolean(o.audio)}
                    onChange={(e) => set({ audio: e.target.checked ? { volume: 1, loop: true, refDistance: 2, maxDistance: 30 } : undefined })} />
                  <span>Positional sound (plays from this object's own place in the room)</span>
                </label>
                {o.audio ? (
                  <>
                    {/* Uncontrolled + commit-on-blur, the same convention as the model URL field above: validating a URL on every keystroke would reject each incomplete character typed and make the field feel frozen. No url yet = enabled but silent, a valid in-between state. */}
                    <label className="block text-[10px]">Sound file (https://, /path or data:audio/…)<input className={field} type="text" aria-label={`${o.id} audio url`} defaultValue={o.audio.url ?? ""} placeholder="https://"
                      onBlur={(e) => { const url = e.target.value.trim(); if (!url) { set({ audio: { ...o.audio!, url: undefined } }); return; } if (isValidAudioUrl(url)) set({ audio: { ...o.audio!, url } }); else e.target.value = o.audio!.url ?? ""; }} /></label>
                    <label className="block text-[10px]">Volume<input className={field} type="number" min={0} max={1} step={0.05} aria-label={`${o.id} audio volume`} value={o.audio.volume}
                      onChange={(e) => { const v = Number(e.target.value); set({ audio: { ...o.audio!, volume: Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1 } }); }} /></label>
                    <label className="flex items-center gap-1 text-[10px]">
                      <input type="checkbox" aria-label={`${o.id} audio loop`} checked={o.audio.loop}
                        onChange={(e) => set({ audio: { ...o.audio!, loop: e.target.checked } })} />
                      <span>Loop while sound is on</span>
                    </label>
                    <label className="block text-[10px]">Full volume within (m)<input className={field} type="number" min={0.1} max={50} step={0.1} aria-label={`${o.id} audio ref distance`} value={o.audio.refDistance}
                      onChange={(e) => { const v = Number(e.target.value); set({ audio: { ...o.audio!, refDistance: Number.isFinite(v) ? Math.max(0.1, Math.min(50, v)) : 2 } }); }} /></label>
                    <label className="block text-[10px]">Inaudible beyond (m)<input className={field} type="number" min={1} max={200} step={1} aria-label={`${o.id} audio max distance`} value={o.audio.maxDistance}
                      onChange={(e) => { const v = Number(e.target.value); set({ audio: { ...o.audio!, maxDistance: Number.isFinite(v) ? Math.max(1, Math.min(200, v)) : 30 } }); }} /></label>
                    <p className="opacity-70">Visitors hear this only after they turn the space's sound on — browsers refuse to start audio before a real click, so there is no setting here that bypasses it.</p>
                  </>
                ) : null}
              </div>
              <div className="space-y-1 rounded border p-1.5">
                <label className="flex items-center gap-1">
                  <input type="checkbox" aria-label={`${o.id} enable particles`} checked={Boolean(o.particles)}
                    onChange={(e) => set({ particles: e.target.checked ? { count: 40, color: "#ffffff", size: 0.05, speed: 0.6, spreadDeg: 45, lifetimeSeconds: 2.5, gravity: 0.3 } : undefined })} />
                  <span>Particles (sparkle, dust, smoke, confetti — a continuous emitter at this object's own place)</span>
                </label>
                {o.particles ? (
                  <>
                    <label className="block text-[10px]">How many<input className={field} type="number" min={1} max={200} step={1} aria-label={`${o.id} particle count`} value={o.particles.count}
                      onChange={(e) => { const v = Math.round(Number(e.target.value)); set({ particles: { ...o.particles!, count: Number.isFinite(v) ? Math.max(1, Math.min(200, v)) : 40 } }); }} /></label>
                    <label className="block text-[10px]">Colour<input className={field} type="color" aria-label={`${o.id} particle colour`} value={o.particles.color}
                      onChange={(e) => set({ particles: { ...o.particles!, color: e.target.value } })} /></label>
                    <label className="block text-[10px]">Size (m)<input className={field} type="number" min={0.005} max={2} step={0.005} aria-label={`${o.id} particle size`} value={o.particles.size}
                      onChange={(e) => { const v = Number(e.target.value); set({ particles: { ...o.particles!, size: Number.isFinite(v) ? Math.max(0.005, Math.min(2, v)) : 0.05 } }); }} /></label>
                    <label className="block text-[10px]">Speed (m/s)<input className={field} type="number" min={0} max={10} step={0.1} aria-label={`${o.id} particle speed`} value={o.particles.speed}
                      onChange={(e) => { const v = Number(e.target.value); set({ particles: { ...o.particles!, speed: Number.isFinite(v) ? Math.max(0, Math.min(10, v)) : 0.6 } }); }} /></label>
                    <label className="block text-[10px]">Spread (° — 0 = a thin jet, 180 = a full sphere)<input className={field} type="number" min={0} max={180} step={1} aria-label={`${o.id} particle spread`} value={o.particles.spreadDeg}
                      onChange={(e) => { const v = Number(e.target.value); set({ particles: { ...o.particles!, spreadDeg: Number.isFinite(v) ? Math.max(0, Math.min(180, v)) : 45 } }); }} /></label>
                    <label className="block text-[10px]">Lifetime (s)<input className={field} type="number" min={0.2} max={10} step={0.1} aria-label={`${o.id} particle lifetime`} value={o.particles.lifetimeSeconds}
                      onChange={(e) => { const v = Number(e.target.value); set({ particles: { ...o.particles!, lifetimeSeconds: Number.isFinite(v) ? Math.max(0.2, Math.min(10, v)) : 2.5 } }); }} /></label>
                    <label className="block text-[10px]">Gravity (m/s² — negative drifts upward, e.g. embers or bubbles)<input className={field} type="number" min={-5} max={5} step={0.1} aria-label={`${o.id} particle gravity`} value={o.particles.gravity}
                      onChange={(e) => { const v = Number(e.target.value); set({ particles: { ...o.particles!, gravity: Number.isFinite(v) ? Math.max(-5, Math.min(5, v)) : 0.3 } }); }} /></label>
                  </>
                ) : null}
              </div>
              {!o.physics ? <ObjectAnimationTimeline o={o} set={set} /> : null}
              {!o.physics ? (
                <div className="space-y-1 rounded border p-1.5">
                  <p className="opacity-70">Keyframes — start from a preset above, or build your own. Each one holds its own position, turn and the easing curve INTO it from the previous keyframe (a keyframe that omits position or turn keeps whatever the previous one resolved to).</p>
                  {(o.animation ?? []).map((kf, ki) => {
                    const setKf = (patch: Partial<ObjectKeyframe>) => {
                      const next = (o.animation ?? []).map((x, i) => (i === ki ? { ...x, ...patch } : x));
                      set({ animation: next });
                    };
                    const removeKf = () => {
                      const next = (o.animation ?? []).filter((_, i) => i !== ki);
                      set({ animation: next.length ? next : undefined });
                    };
                    const pos = kf.position ?? o.position;
                    const rot = kf.rotationY ?? o.rotationY;
                    return (
                      <div key={ki} className="flex flex-wrap items-end gap-1 border-t pt-1 first:border-t-0 first:pt-0">
                        <span className="text-[10px] opacity-60">#{ki + 1}</span>
                        <label className="text-[10px]">ms<input className="w-14" type="number" min={0} max={60000} step={100} aria-label={`${o.id} keyframe ${ki + 1} time`} value={kf.timeMs}
                          onChange={(e) => setKf({ timeMs: Math.max(0, Math.min(60000, Number(e.target.value) || 0)) })} /></label>
                        {(["x", "y", "z"] as const).map((axis, a) => (
                          <label key={axis} className="text-[10px]">{axis}<input className="w-14" type="number" step={0.1} aria-label={`${o.id} keyframe ${ki + 1} ${axis}`} value={pos[a]}
                            onChange={(e) => { const p = [...pos] as SpaceObject["position"]; p[a] = Number(e.target.value) || 0; setKf({ position: p }); }} /></label>
                        ))}
                        <label className="text-[10px]">Turn°<input className="w-14" type="number" step={15} aria-label={`${o.id} keyframe ${ki + 1} turn`} value={rot}
                          onChange={(e) => setKf({ rotationY: Number(e.target.value) || 0 })} /></label>
                        <label className="text-[10px]">Ease in<select className="w-20" aria-label={`${o.id} keyframe ${ki + 1} easing`} value={kf.easing}
                          onChange={(e) => setKf({ easing: e.target.value as ObjectKeyframe["easing"] })}>
                          {EASING_OPTIONS.map((name) => <option key={name} value={name}>{EASING_LABEL[name]}</option>)}
                        </select></label>
                        <button type="button" className="rounded border px-1.5" aria-label={`Remove keyframe ${ki + 1}`} onClick={removeKf}>×</button>
                      </div>
                    );
                  })}
                  <button type="button" className="rounded border px-2 py-1" onClick={() => {
                    const list = o.animation ?? [];
                    const last = list[list.length - 1];
                    const nextKf: ObjectKeyframe = { timeMs: Math.min(60_000, (last?.timeMs ?? 0) + 1000), position: last?.position ?? o.position, rotationY: last?.rotationY ?? o.rotationY, easing: "linear" };
                    set({ animation: [...list, nextKf] });
                  }}>Add keyframe</button>
                </div>
              ) : null}
              <button type="button" className="rounded border px-2 py-1" onClick={() => commit(pruneSpace({ ...space, objects: space.objects.filter((_, k) => k !== n), stops: space.stops.map((st) => (st.hotspot?.objectId === o.id ? { ...st, hotspot: undefined } : st)) }))}>Delete</button>
            </div>
          );
        })}
        <div className="flex flex-wrap gap-1">
          {PRIMITIVE_TYPES.map((t) => (
            <button key={t} type="button" className="rounded border px-2 py-1" disabled={space.objects.length >= 120} onClick={() => {
              let k = space.objects.length + 1;
              while (space.objects.some((o) => o.id === `${t}-${k}`)) k++;
              commit({ ...space, objects: [...space.objects, { id: `${t}-${k}`, type: t, position: [0, 0, 0], rotationY: 0, size: [0.6, 0.6, 0.6], material: "accent" }] });
            }}>+ {t}</button>
          ))}
          {SCREEN_ADD.map((a) => (
            <button key={a.type} type="button" className="rounded border px-2 py-1" disabled={space.objects.length >= 120} onClick={() => {
              let k = space.objects.length + 1;
              while (space.objects.some((o) => o.id === `${a.type}-${k}`)) k++;
              const id = `${a.type}-${k}`;
              commit({ ...space, objects: [...space.objects, { id, type: a.type, label: a.label, position: [0, a.y, 0], rotationY: 0, ...(a.size ? { size: a.size } : {}) }] });
            }}>+ {a.label}</button>
          ))}
        </div>
        <label className="block">Add your own 3D model (.glb/.gltf)<input className={field} type="url" aria-label="New model URL" placeholder="https://…model.glb" disabled={space.objects.length >= 120}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const url = e.currentTarget.value.trim();
            if (!isValidModelUrl(url)) return;
            let k = space.objects.length + 1;
            while (space.objects.some((o) => o.id === `model-${k}`)) k++;
            commit({ ...space, objects: [...space.objects, { id: `model-${k}`, type: "model", modelUrl: url, position: [0, 0, 0], rotationY: 0, scale: 1 }] });
            e.currentTarget.value = "";
          }} /></label>
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>People</legend>
        <p className="opacity-70">A visitor can click a person in the room, or use Talk in the text view, and hear their lines.</p>
        {(space.characters ?? []).map((character, n) => {
          const set = (patch: Partial<SpaceCharacter>) => commit({ ...space, characters: (space.characters ?? []).map((c, k) => (k === n ? { ...c, ...patch } : c)) });
          return (
            <div key={character.id} className="space-y-1 rounded border p-2">
              <label className="block">Name<input className={field} aria-label={`${character.id} name`} maxLength={60} value={character.name} onChange={(e) => set({ name: e.target.value || " " })} /></label>
              <div className="grid grid-cols-3 gap-1">
                {(["x", "y", "z"] as const).map((axis, a) => (
                  <label key={axis}>{axis}<input className={field} type="number" step={0.1} aria-label={`${character.id} ${axis}`} value={character.position[a]}
                    onChange={(e) => { const p = [...character.position] as SpaceCharacter["position"]; p[a] = Number(e.target.value) || 0; set({ position: p }); }} /></label>
                ))}
              </div>
              <label className="block">Turn (°)<input className={field} type="number" step={15} aria-label={`${character.id} turn`} value={character.rotationY}
                onChange={(e) => set({ rotationY: Number(e.target.value) || 0 })} /></label>
              <label className="block">Clothes<input className={field} type="color" aria-label={`${character.id} colour`} value={character.color}
                onChange={(e) => set({ color: e.target.value })} /></label>
              {character.lines.map((line, li) => (
                <label key={line.id} className="block">Line {li + 1}
                  <textarea className={field} aria-label={`${character.id} line ${li + 1}`} maxLength={280} value={line.text}
                    onChange={(e) => set({ lines: character.lines.map((item, k) => (k === li ? { ...item, text: e.target.value || " " } : item)) })} />
                </label>
              ))}
              <div className="flex flex-wrap gap-1">
                <button type="button" className="rounded border px-2 py-1" disabled={character.lines.length >= 12} onClick={() => {
                  let k = character.lines.length + 1;
                  while (character.lines.some((line) => line.id === `line-${k}`)) k++;
                  set({ lines: [...character.lines, { id: `line-${k}`, text: "…" }] });
                }}>Add line</button>
                <button type="button" className="rounded border px-2 py-1" disabled={character.lines.length <= 1} onClick={() => set({ lines: character.lines.slice(0, -1) })}>Remove last line</button>
                <button type="button" className="rounded border px-2 py-1" onClick={() => commit(pruneSpace({ ...space, characters: (space.characters ?? []).filter((_, k) => k !== n) }))}>Remove person</button>
              </div>
            </div>
          );
        })}
        <button type="button" className="rounded border px-2 py-1" disabled={(space.characters ?? []).length >= 12} onClick={() => {
          const list = space.characters ?? [];
          let k = list.length + 1;
          while (list.some((c) => c.id === `person-${k}`) || space.objects.some((o) => o.id === `person-${k}`)) k++;
          commit({
            ...space,
            characters: [...list, { id: `person-${k}`, name: `Person ${k}`, position: [0, 0, 1.5], rotationY: 180, color: "#c4a574", lines: [{ id: "line-1", text: "Hello." }] }],
          });
        }}>Add person</button>
      </fieldset>

      <SpaceInteractionEditor space={space} commit={commit} field={field} />
      <SpaceLibraryPanel space={space} commit={commit} field={field} projectId={projectId} />

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Export and import</legend>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded border px-2 py-1" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              const THREE = await import("three");
              const { buildSpace, exportSpaceGlb } = await import("@/lib/create/immersive-space-three");
              const built = await buildSpace(THREE, space, { motion: false });
              const blob = await exportSpaceGlb(THREE, built);
              built.dispose();
              download(`${space.name.replace(/[^\w-]+/g, "-").toLowerCase() || "space"}.glb`, blob);
            } catch {
              setError("Could not export the 3D file in this browser.");
            } finally {
              setBusy(false);
            }
          }}>{busy ? "Exporting…" : "Download GLB (Blender)"}</button>
          <button type="button" className="rounded border px-2 py-1" onClick={() => download(`${space.name.replace(/[^\w-]+/g, "-").toLowerCase() || "space"}.kebu-space.json`, new Blob([JSON.stringify(space, null, 2)], { type: "application/json" }))}>Download space (JSON)</button>
          <button type="button" className="rounded border px-2 py-1" onClick={() => fileInput.current?.click()}>Import space (JSON)</button>
          <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label="Import space file" onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 512_000) return setError("That file is too large to be a KEBU space.");
            try {
              commit(JSON.parse(await file.text()) as ImmersiveSpace);
            } catch {
              setError("That file isn't a KEBU space.");
            }
          }} />
        </div>
      </fieldset>
      {error ? <p role="alert" className="text-red-700">{error}</p> : null}
    </div>
  );
}
