"use client";

import { ModelUploadButton } from "./asset-url-picker";
import { readSpaceCloudDraft, saveSpaceCloudDraft } from "@/lib/studio/product-cloud-draft";
import { readSpaceDraft, saveSpaceDraft, type ProductDraftScope } from "@/lib/studio/product-draft";
import { useRef, useState } from "react";
import {
  cameraBetween,
  MATERIAL_KEYS,
  materialSchema,
  parseImmersiveSpace,
  PRIMITIVE_TYPES,
  SPACE_PRESETS,
  TIMES_OF_DAY,
  type ImmersiveSpace,
  type CameraPose,
  type MaterialKey,
  type SpaceObject,
  type SpaceMaterial,
} from "@/lib/create/immersive-space";

const MATERIAL_LABEL: Record<MaterialKey, string> = {
  shell: "Walls", trim: "Trim", floor: "Floor", upholstery: "Upholstery", accent: "Accent fabric",
  wood: "Wood", metal: "Metal", light: "Light colour",
};
const PRESET_LABEL: Record<keyof typeof SPACE_PRESETS, string> = { aircraft: "Private aircraft cabin", restaurant: "Restaurant dining room", screening: "Screening room with vintage TV" };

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
export function ImmersiveSpaceInspector({ value, onChange, scope, projectId }: { projectId?: string; scope?: ProductDraftScope | null; value: unknown; onChange: (space: ImmersiveSpace) => void }) {
  const parsed = parseImmersiveSpace(value ?? SPACE_PRESETS.restaurant());
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const revision = useRef<{scope: string; value: number} | null>(null);
  const [modelUrl, setModelUrl] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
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
    setNotice("");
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
        revision.current = {scope:key, value:next};
        setNotice("Environment saved to your Kebu workspace.");
        return;
      }
      const saved = await readSpaceCloudDraft(owner);
      if (!saved) return setNotice("No environment saved in this workspace.");
      const result = parseImmersiveSpace(JSON.parse(saved.draft));
      if (!result.ok) return setNotice(result.error);
      if (!window.confirm("Replace the current environment with “" + result.space.name + "” from your workspace?")) return;
      commit(result.space);
      revision.current = {scope:key, value:saved.revision};
      setNotice("Opened the workspace environment.");
    } catch {
      setNotice("Cloud access failed. Keep a device copy or export JSON before retrying.");
    } finally {
      setBusy(false);
    }
  }
  const addModel = (url: string) => {
    const next: ImmersiveSpace = {...space, objects: [...space.objects, {
      id: "model-" + crypto.randomUUID(), type: "model", modelUrl: url.trim(),
      position: [0, 0, 0], rotationY: 0, size: [1, 1, 1],
    }]};
    commit(next);
    if (parseImmersiveSpace(next).ok) setModelUrl("");
  };
  const layout = space.layout;
  const setLayout = (patch: Record<string, unknown>) => commit({ ...space, layout: { ...layout, ...patch } as ImmersiveSpace["layout"] });
  const num = (label: string, v: number, min: number, max: number, step: number, set: (n: number) => void) => (
    <label key={label} className="block text-xs">{label} · {v}
      <input className="w-full" type="range" min={min} max={max} step={step} value={v} aria-label={label} onChange={(e) => set(Number(e.target.value))} />
    </label>
  );

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-4 text-xs" data-testid="space-inspector">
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
        {num("Length (m)", space.shell.length, 3, 40, 0.5, (length) => commit({ ...space, shell: { ...space.shell, length } }))}
        {num("Width (m)", space.shell.width, 2, 30, 0.1, (width) => commit({ ...space, shell: { ...space.shell, width } }))}
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Light</legend>
        <label className="block">Time of day<select className={field} aria-label="Time of day" value={space.time} onChange={(e) => commit({ ...space, time: e.target.value as ImmersiveSpace["time"] })}>
          {TIMES_OF_DAY.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        {num("Interior lights", space.lighting.interior, 0, 3, 0.1, (interior) => commit({ ...space, lighting: { ...space.lighting, interior } }))}
        {num("Daylight", space.lighting.daylight, 0, 3, 0.1, (daylight) => commit({ ...space, lighting: { ...space.lighting, daylight } }))}
        {num("Sun direction (degrees)", space.lighting.sunDirection ?? -80, -180, 180, 1, sunDirection => commit({ ...space, lighting: { ...space.lighting, sunDirection } }))}
        {num("Sun elevation (degrees)", space.lighting.sunElevation ?? 35, 5, 85, 1, sunElevation => commit({ ...space, lighting: { ...space.lighting, sunElevation } }))}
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
              <div className="col-span-2 grid grid-cols-2 gap-2">
                <label>Surface<select className={field} aria-label={MATERIAL_LABEL[key] + " surface"} value={m.pattern}
                  onChange={e => set({pattern: e.target.value as SpaceMaterial["pattern"]})}>
                  {materialSchema.shape.pattern.removeDefault().options.map(pattern => <option key={pattern}>{pattern}</option>)}
                </select></label>
                {num(MATERIAL_LABEL[key] + " metalness", m.metalness, 0, 1, 0.05, metalness => set({metalness}))}
              </div>
            </div>
          );
        })}
      </fieldset>

      <fieldset className="space-y-2 rounded border p-2">
        <legend>Chapters</legend>
        <p className="opacity-70">To set a chapter’s camera, open it in the preview, frame the shot and press “Use this view”.</p>
        {space.stops.map((s, n) => {
          const points = s.waypoints ?? [];
          const set = (patch: Partial<typeof s>) => commit({ ...space, stops: space.stops.map((x, k) => (k === n ? { ...x, ...patch } : x)) });
          return (
            <details key={s.id} className="rounded border p-2" open={n === 0}>
              <summary>{n + 1}. {s.title}</summary>
              <div className="mt-2 space-y-2">
                <details className="rounded border p-2">
                  <summary>Camera path</summary>
                  {num("Travel time (seconds)", s.flightSeconds ?? 1.4, 0, 30, 0.1, flightSeconds => set({flightSeconds}))}
                  <p>Zero seconds cuts directly to the destination. Switch chapters to preview.</p>
                  {[...points, s.camera].map((pose, i) => {
                    const destination = i === points.length;
                    const title = destination ? "Destination" : "Waypoint " + (i + 1);
                    function change(next: CameraPose) {
                      if (destination) set({camera:next});
                      else set({waypoints:points.map((point, index) => index === i ? next : point)});
                    }
                    return <fieldset key={i} className="my-2 rounded border p-2">
                      <legend>{title}</legend>
                      {(["position", "target"] as const).map(key => <div key={key} className="grid grid-cols-3 gap-1">
                        {["X","Y","Z"].map((axis, j) => <label key={axis}>{key === "position" ? "Camera" : "Aim"} {axis}
                          <input className={field} type="number" step="0.1" aria-label={title+" "+key+" "+axis}
                            value={pose[key][j]} onChange={event => {
                              const vector: CameraPose["position"] = [...pose[key]];
                              vector[j] = event.target.valueAsNumber || 0;
                              change({...pose,[key]:vector});
                            }}/>
                        </label>)}
                      </div>)}
                      {num(title+" field of view", pose.fov, 20, 90, 1, fov => change({...pose,fov}))}
                      {!destination && <button type="button" onClick={() => set({waypoints:points.filter((_, k) => k !== i)})}>Remove waypoint</button>}
                    </fieldset>;
                  })}
                  <button type="button" className="rounded border px-2 py-2" disabled={points.length >= 12}
                    onClick={() => {
                      const previous = points.at(-1) ?? space.stops[(n + space.stops.length - 1) % space.stops.length].camera;
                      const middle = cameraBetween(previous, s.camera, 0.5);
                      set({waypoints:[...points, middle]});
                    }}>Add waypoint</button>
                </details>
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
        <details className="rounded border p-2">
          <summary>Place a 3D model</summary>
          <label className="block">Public GLB link
            <input type="url" className={field} placeholder="https://…/model.glb" value={modelUrl}
              onChange={e => setModelUrl(e.target.value)} />
          </label>
          <button type="button" disabled={!modelUrl.trim()} className="my-2 rounded border px-3 py-2" onClick={() => addModel(modelUrl)}>Add model to room</button>
          {projectId && <ModelUploadButton projectId={projectId} draftScope={scope ?? undefined} onUploaded={addModel}/>}
        </details>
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
              {num("Rotation (degrees)", o.rotationY, -180, 180, 1, rotationY => set({rotationY}))}
              {o.type === "model" && <>
                <p className="break-all">{o.modelUrl}</p>
                {num("Model height (m)", o.size![1], 0.05, 20, 0.05, height => set({size:[height,height,height]}))}
              </>}
              {o.type !== "model" && o.size && (["Width", "Height", "Depth"] as const).map((name, axis) => {
                if ((o.type === "sphere" && axis > 0) || (o.type === "cylinder" && axis === 2) ||
                    (o.type === "plane" && axis === 2) || (o.type === "arch" && axis === 1)) return null;
                return num(name + " (m)", o.size![axis], 0.05, 5, 0.05, value => {
                  const size: NonNullable<SpaceObject["size"]> = [...o.size!];
                  size[axis] = value;
                  if (o.type === "sphere") size.fill(value);
                  set({size});
                });
              })}
              {["sphere", "box", "cylinder", "model"].includes(o.type) && <>
                <label className="flex gap-2"><input type="checkbox" checked={!!o.drop}
                  onChange={e => set({drop: e.target.checked ? {height: 0.8, restitution: 0.55, delay: 0} : undefined})}/>
                  Drop onto this position</label>
                {o.drop && <>
                  <label className="flex gap-2">
                    <input type="checkbox" checked={!!o.drop.collide} onChange={e => set({drop:{...o.drop!, collide:e.target.checked}})}/>
                    Land on the first solid surface below the centre
                  </label>
                  {num("Drop height (m)", o.drop.height, 0.05, space.shell.height, 0.05, height => set({drop:{...o.drop!, height}}))}
                  {num("Bounce", o.drop.restitution, 0, 0.9, 0.05, restitution => set({drop:{...o.drop!, restitution}}))}
                  {num("Delay (s)", o.drop.delay, 0, 20, 0.1, delay => set({drop:{...o.drop!, delay}}))}
                </>}
              </>}
              {o.type !== "model" && <label className="block">Material<select className={field} aria-label={`${o.id} material`} value={o.material ?? "accent"} onChange={(e) => set({ material: e.target.value as MaterialKey })}>
                {MATERIAL_KEYS.map((k) => <option key={k} value={k}>{MATERIAL_LABEL[k]}</option>)}</select></label>}
              <button type="button" className="rounded border px-2 py-1" onClick={() => commit({ ...space, objects: space.objects.filter((_, k) => k !== n) })}>Delete</button>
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
        </div>
      </fieldset>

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
    </fieldset>
  );
}
