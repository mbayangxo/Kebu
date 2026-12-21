"use client";
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState } from "react";
import { ProductStudio } from "../studio/product-studio";
import { CutoutStudio } from "@/app/components/create/cutout-studio";
import { uploadProjectAsset } from "@/lib/create/upload-project-asset";
import { resolveClientDataMode } from "@/lib/create/data-mode";
import { isModelAssetUrl, modelUploadsEnabled } from "@/lib/create/site-asset-upload";
import type { ProductDraftScope } from "@/lib/studio/product-draft";

type Asset = { id: string; url: string; kind: string; alt: string | null };

/**
 * URL field and project asset library for a scene. Photos also support cutouts.
 */
export function AssetUrlPicker({ projectId, label, value, onChange, kind = "image", placeholder = "https://… or /path" }: {
  projectId?: string;
  label: string;
  value: string;
  onChange: (url: string) => void;
  kind?: "image" | "video";
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cutout, setCutout] = useState<string | null>(null);

  async function load() {
    if (!projectId) return;
    setError(null);
    setAssets(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(typeof data.error === "string" ? data.error : "Could not load your library."); return; }
      const rows: Asset[] = Array.isArray(data.assets) ? data.assets : [];
      setAssets(rows.filter((asset) => kind === "video"
        ? asset.kind === "video"
        : asset.kind !== "video" && asset.kind !== "audio" && !isModelAssetUrl(asset.url)));
    } catch {
      setError("Network error. Your current layer is unchanged.");
    }
  }

  return (
    <div className="block">
      <label className="block">{label}
        {kind === "video" ? (
          <input key={value} className="block w-full border p-2" maxLength={500} placeholder={placeholder} defaultValue={value}
            onBlur={(event) => { if (event.target.value !== value) onChange(event.target.value); }}
            onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} />
        ) : (
          <input className="block w-full border p-2" maxLength={500} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
        )}
      </label>
      {projectId ? (
        <div className="mt-1 flex flex-wrap gap-2">
          <button type="button" className="rounded border px-2 py-1" aria-expanded={open} onClick={() => { const next = !open; setOpen(next); if (next) void load(); }}>
            {open ? "Close library" : kind === "video" ? "Choose video from library" : "Choose from library"}
          </button>
          {kind === "image" && <button type="button" className="rounded border px-2 py-1" onClick={() => setCutout(value && !value.startsWith("#") ? value : "")}>
            {value ? "Cut out this photo" : "Cut out a photo"}
          </button>}
        </div>
      ) : null}
      {open ? (
        <div className="mt-2 rounded border p-2" role="group" aria-label={`${label} library`}>
          {error ? <div><p role="alert" className="text-red-700">{error}</p><button type="button" className="underline" onClick={() => void load()}>Retry library</button></div> : null}
          {assets === null && !error ? <p role="status">Loading library…</p> : null}
          {assets?.length === 0 ? <p>{kind === "video" ? "No videos yet. Upload a finished video in Assets." : "No photos yet. Upload one in Assets, or cut one out."}</p> : null}
          {kind === "video" ? <ul className="space-y-1">
            {assets?.map((asset, index) => <li key={asset.id}>
              <button type="button" className="min-h-10 w-full rounded border px-2 text-left break-all" aria-pressed={asset.url === value}
                onClick={() => { onChange(asset.url); setOpen(false); }}>
                Use {asset.alt || asset.url.split(/[?#]/, 1)[0].split("/").pop() || `video ${index + 1}`}
              </button>
            </li>)}
          </ul> : <div className="grid grid-cols-3 gap-1">
            {assets?.map((a) => (
              <button key={a.id} type="button" aria-pressed={a.url === value} aria-label={`Use ${a.alt || "photo"}`}
                className={`aspect-square overflow-hidden rounded border ${a.url === value ? "ring-2 ring-black" : ""}`}
                style={{ background: "repeating-conic-gradient(#e5e5e5 0% 25%, #fff 0% 50%) 50% / 12px 12px" }}
                onClick={() => { onChange(a.url); setOpen(false); }}>
                <img src={a.url} alt="" loading="lazy" className="h-full w-full object-contain" />
              </button>
            ))}
          </div>}
        </div>
      ) : null}
      {cutout !== null && projectId ? (
        <CutoutStudio
          src={cutout || undefined}
          upload={(file) => uploadProjectAsset(projectId, file, "section", resolveClientDataMode())}
          onClose={() => setCutout(null)}
          onSaved={(url) => { setCutout(null); onChange(url); setAssets(null); }}
        />
      ) : null}
    </div>
  );
}

type GeneratedModel = { id: string; kind: string; state: string; created_at: string };

function GeneratedModelPicker({ projectId, onImported }: {
  projectId: string;
  onImported: (url: string) => void;
}) {
  const [models, setModels] = useState<GeneratedModel[] | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const applyModel = useRef(onImported);
  useEffect(() => { applyModel.current = onImported; }, [onImported]);
  useEffect(() => () => operation.current?.abort(), []);

  async function transfer(action: "list" | "import") {
    operation.current?.abort();
    const controller = new AbortController();
    operation.current = controller;
    setBusy(true);
    setError("");
    try {
      const response = action === "list"
        ? await fetch("/api/studio/media-generation", { signal: controller.signal })
        : await fetch(`/api/projects/${projectId}/assets/import-generated-model`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jobId: selected }),
            signal: controller.signal,
          });
      const data = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) throw new Error(data.error ?? "Could not load the generated model.");
      if (action === "list") {
        setModels((data.jobs as GeneratedModel[]).filter((job) => job.kind === "model" && job.state === "succeeded"));
      } else {
        if (typeof data.url !== "string") throw new Error("The import did not return a model.");
        applyModel.current(data.url);
        setModels(null);
        setSelected("");
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Model import failed.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return (
    <div className="my-2 space-y-2">
      <button type="button" className="rounded border px-2 py-1" disabled={busy}
        onClick={() => void transfer("list")}>Find Studio models</button>
      {models?.length === 0 && <p>No completed Studio models yet. Check the job in Studio, then refresh here.</p>}
      {!!models?.length && (
        <div className="space-y-2">
          <label className="block">Generated model
            <select className="block max-w-full rounded border p-2" value={selected}
              disabled={busy} onChange={(event) => setSelected(event.target.value)}>
              <option value="">Choose a model</option>
              {models.map((model) => <option key={model.id} value={model.id}>
                {new Date(model.created_at).toLocaleString()} · {model.id.slice(0, 8)}
              </option>)}
            </select>
          </label>
          <button type="button" className="rounded border px-2 py-1" disabled={busy || !selected}
            onClick={() => void transfer("import")}>Import to this scene</button>
        </div>
      )}
      {busy && <p role="status">{models ? "Working with your Studio models…" : "Loading your Studio models…"}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

/**
 * Upload a .glb into the project library and use it as a scene's 3D model.
 * Hidden until the storage rollout (supabase/rollouts/site-assets-glb-models.sql)
 * is applied and NEXT_PUBLIC_KEBU_MODEL_UPLOADS=enabled.
 */
export function ModelUploadButton({ projectId, draftScope, onUploaded }: { projectId?: string; draftScope?: ProductDraftScope; onUploaded: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const studioKey = draftScope ? `${draftScope.userId}:${draftScope.businessId ?? "personal"}` : projectId;
  const generateLink = <a className="inline-block py-2 text-sm underline" href="/studio#ai-media" target="_blank" rel="noopener noreferrer">Generate a 3D model in Studio</a>;
  if (!projectId || !modelUploadsEnabled()) return <>{generateLink}<ProductStudio key={studioKey} draftScope={draftScope} cloudDrafts={Boolean(draftScope)} /></>;
  async function upload(id:string,file:File){
    setBusy(true);
    setMessage(null);
    try {
      const result=await uploadProjectAsset(id,file,"model",resolveClientDataMode());
      if(!result.ok){ setMessage(result.error); throw new Error("Upload rejected"); }
      onUploaded(result.url);
    } catch(error){
      setMessage(previous=>previous||"Model upload failed. Please try again.");
      throw error;
    } finally { setBusy(false); }
  }
  return (
    <div className="mt-1">
      <label className="inline-block cursor-pointer rounded border px-2 py-1">
        {busy ? "Uploading model…" : "Upload .glb model"}
        <input type="file" accept=".glb,model/gltf-binary" className="sr-only" disabled={busy} onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          await upload(projectId,file).catch(()=>undefined);
        }} />
      </label>
      {generateLink}
      <GeneratedModelPicker key={"generated:" + projectId} projectId={projectId} onImported={onUploaded} />
      <ProductStudio key={studioKey} draftScope={draftScope} cloudDrafts={Boolean(draftScope)} insert={file=>upload(projectId,file)} />
      {message ? <p role="alert" className="text-red-700">{message}</p> : null}
    </div>
  );
}
