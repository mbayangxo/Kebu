"use client";

import { useRef, useState } from "react";
import { expandSpace, type ImmersiveSpace } from "@/lib/create/immersive-space";
import {
  MARKETPLACE_KIND_FOR_PACKAGE,
  mergePackage,
  packEnvironment,
  packObjects,
  packTimeline,
  parseSpacePackage,
  spacePackageFile,
  type SpacePackage,
  type SpacePackageKind,
} from "@/lib/create/space-package";

type LibraryItem = { id: string; name: string; kind: string; fileUrl: string; source: "mine" | "acquired"; status?: string };

const isPackageUrl = (u: string) => /\.kebu-space\.json(\?|#|$)/i.test(u);

/**
 * Save parts of a 3D space as reusable packages (environment, object kit,
 * animation), keep them in the site's library, publish them through the
 * existing Creative Assets marketplace, and add packages back into any space.
 */
export function SpaceLibraryPanel({ space, commit, field, projectId }: { space: ImmersiveSpace; commit: (s: ImmersiveSpace) => void; field: string; projectId?: string }) {
  const [what, setWhat] = useState<SpacePackageKind>("environment");
  const [picked, setPicked] = useState<string[]>([]);
  const [timelineId, setTimelineId] = useState<string>("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [status, setStatus] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [library, setLibrary] = useState<LibraryItem[] | null>(null);
  const [pending, setPending] = useState<SpacePackage | null>(null);
  const [target, setTarget] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const objects = expandSpace(space).filter((o) => space.objects.some((x) => x.id === o.id));
  const timelines = space.timelines ?? [];
  const btn = "rounded border px-2 py-1 disabled:opacity-40";

  const build = (): SpacePackage | null => {
    if (what === "environment") return packEnvironment(space, name || space.name);
    if (what === "object") return picked.length ? packObjects(space, picked, name || undefined) : null;
    return packTimeline(space, timelineId || timelines[0]?.id || "", name || undefined);
  };

  const upload = async (pkg: SpacePackage): Promise<string> => {
    if (!projectId) throw new Error("Open this site in Builder to save to its library.");
    const form = new FormData();
    form.append("file", spacePackageFile(pkg));
    form.append("kind", "space");
    const res = await fetch(`/api/projects/${projectId}/assets/upload`, { method: "POST", body: form, headers: { "X-Kebu-Data-Mode": "normal" } });
    const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !json.url) throw new Error(json.error ?? "Could not save the package.");
    return json.url;
  };

  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    setStatus(null);
    try { setStatus({ tone: "ok", text: await fn() }); } catch (e) { setStatus({ tone: "error", text: e instanceof Error ? e.message : "Something went wrong." }); }
    finally { setBusy(false); }
  };

  const download = () => {
    const pkg = build();
    if (!pkg) return;
    const url = URL.createObjectURL(spacePackageFile(pkg));
    const a = document.createElement("a");
    a.href = url;
    a.download = spacePackageFile(pkg).name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const loadLibrary = () => run(async () => {
    const [mine, acquired] = await Promise.all([
      fetch("/api/studio/creative-assets/developer").then((r) => (r.ok ? r.json() : { items: [] })).catch(() => ({ items: [] })),
      fetch("/api/studio/creative-assets/library").then((r) => (r.ok ? r.json() : { items: [] })).catch(() => ({ items: [] })),
    ]) as [{ items?: { id: string; name: string; kind: string; fileUrl: string; status: string }[] }, { items?: { asset: { id: string; name: string; kind: string; fileUrl: string } }[] }];
    const items: LibraryItem[] = [
      ...(mine.items ?? []).filter((i) => isPackageUrl(i.fileUrl)).map((i) => ({ id: i.id, name: i.name, kind: i.kind, fileUrl: i.fileUrl, source: "mine" as const, status: i.status })),
      ...(acquired.items ?? []).filter((i) => isPackageUrl(i.asset.fileUrl)).map((i) => ({ ...i.asset, source: "acquired" as const })),
    ];
    setLibrary(items);
    return items.length ? `${items.length} 3D package${items.length === 1 ? "" : "s"} in your library.` : "No 3D packages in your library yet.";
  });

  const stage = (pkg: SpacePackage) => {
    if (pkg.kind === "animation") { setPending(pkg); setTarget(objects[0]?.id ?? ""); return `“${pkg.name}” is ready — choose the object it should move.`; }
    if (pkg.kind === "environment") { setPending(pkg); return `“${pkg.name}” replaces this whole space. Confirm below.`; }
    const merged = mergePackage(space, pkg);
    if (!merged.ok) throw new Error(merged.error);
    commit(merged.space);
    return `Added “${pkg.name}”.`;
  };

  const importUrl = (item: LibraryItem) => run(async () => {
    const res = await fetch(item.fileUrl);
    if (!res.ok) throw new Error("Could not open that package.");
    const parsed = parseSpacePackage(await res.json());
    if (!parsed.ok) throw new Error(parsed.error);
    return stage(parsed.pkg);
  });

  return (
    <fieldset className="space-y-2 rounded border p-2" data-testid="space-library">
      <legend>Save, reuse &amp; publish</legend>
      <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="What to save">
        {(["environment", "object", "animation"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={what === k} className={`${btn} ${what === k ? "bg-black text-white" : ""}`} onClick={() => setWhat(k)}>
            {k === "environment" ? "Whole space" : k === "object" ? "Objects" : "Animation"}
          </button>
        ))}
      </div>
      {what === "object" ? (
        <div className="max-h-32 overflow-auto rounded border p-1">
          {objects.map((o) => (
            <label key={o.id} className="flex items-center gap-1">
              <input type="checkbox" checked={picked.includes(o.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))} />
              {o.label ?? o.id} <span className="opacity-60">({o.type})</span>
            </label>
          ))}
          <p className="text-[11px] opacity-70">Screens on these objects and the rules and timelines that only use them come along.</p>
        </div>
      ) : what === "animation" ? (
        <select className={field} aria-label="Timeline to save" value={timelineId || timelines[0]?.id || ""} onChange={(e) => setTimelineId(e.target.value)}>
          {timelines.length ? timelines.map((t) => <option key={t.id} value={t.id}>{t.name ?? t.id}</option>) : <option value="">No timelines yet</option>}
        </select>
      ) : null}
      <input className={field} aria-label="Package name" placeholder={what === "environment" ? space.name : "Name"} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <textarea className={field} aria-label="Package description" placeholder="Description for the marketplace (optional)" value={description} maxLength={500} rows={2} onChange={(e) => setDescription(e.target.value)} />
      <div className="flex flex-wrap gap-1">
        <button type="button" className={btn} disabled={busy || !build()} onClick={download}>Download</button>
        <button type="button" className={btn} disabled={busy || !build() || !projectId} onClick={() => run(async () => { await upload(build()!); return "Saved to this site's library."; })}>Save to library</button>
        <button type="button" className={btn} disabled={busy || !build() || !projectId} onClick={() => run(async () => {
          const pkg = build()!;
          const fileUrl = await upload(pkg);
          const res = await fetch("/api/studio/creative-assets/developer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: MARKETPLACE_KIND_FOR_PACKAGE[pkg.kind], name: pkg.name, description: description || undefined, category: "3d", tags: ["3d", pkg.kind], fileUrl, publish: true }),
          });
          const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string; item?: { status: string } };
          if (!res.ok) throw new Error(json.error ?? "Could not publish.");
          return json.message ?? (json.item?.status === "published" ? "Published to the marketplace." : "Submitted.");
        })}>Publish to marketplace</button>
      </div>
      {!projectId ? <p className="text-[11px] opacity-70">Saving and publishing need this space to be on a saved site; Download works anywhere.</p> : null}

      <div className="flex flex-wrap gap-1 border-t pt-2">
        <button type="button" className={btn} disabled={busy} onClick={() => fileInput.current?.click()}>Add from file…</button>
        <button type="button" className={btn} disabled={busy} onClick={loadLibrary}>Add from my library</button>
        <input ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="3D package file" onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(async () => {
            if (f.size > 600_000) throw new Error("3D package is too large (max 600 KB).");
            let json: unknown;
            try { json = JSON.parse(await f.text()); } catch { throw new Error("That file isn't a 3D package."); }
            const parsed = parseSpacePackage(json);
            if (!parsed.ok) throw new Error(parsed.error);
            return stage(parsed.pkg);
          });
        }} />
      </div>
      {library?.length ? (
        <ul className="space-y-1">
          {library.map((it) => (
            <li key={`${it.source}-${it.id}`} className="flex items-center justify-between gap-1">
              <span>{it.name} <span className="opacity-60">· {it.kind}{it.status && it.status !== "published" ? ` · ${it.status.replace("_", " ")}` : ""}</span></span>
              <button type="button" className={btn} disabled={busy} onClick={() => importUrl(it)}>Add</button>
            </li>
          ))}
        </ul>
      ) : null}
      {pending ? (
        <div className="space-y-1 rounded bg-black/5 p-2" data-testid="space-library-pending">
          <p>{pending.kind === "animation" ? `Apply “${pending.name}” to:` : `Replace this space with “${pending.name}”?`}</p>
          {pending.kind === "animation" ? (
            <select className={field} aria-label="Object to animate" value={target} onChange={(e) => setTarget(e.target.value)}>
              {objects.map((o) => <option key={o.id} value={o.id}>{o.label ?? o.id}</option>)}</select>
          ) : null}
          <div className="flex gap-1">
            <button type="button" className={btn} onClick={() => {
              const merged = mergePackage(space, pending, { targetObjectId: target });
              if (!merged.ok) { setStatus({ tone: "error", text: merged.error }); return; }
              commit(merged.space);
              setStatus({ tone: "ok", text: `Added “${pending.name}”.` });
              setPending(null);
            }}>{pending.kind === "animation" ? "Apply" : "Replace"}</button>
            <button type="button" className={btn} onClick={() => setPending(null)}>Cancel</button>
          </div>
        </div>
      ) : null}
      {status ? <p role={status.tone === "error" ? "alert" : "status"} className={status.tone === "error" ? "text-red-700" : ""}>{status.text}</p> : null}
    </fieldset>
  );
}
