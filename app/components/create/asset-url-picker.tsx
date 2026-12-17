"use client";
/* eslint-disable @next/next/no-img-element */
import { useState } from "react";
import { CutoutStudio } from "@/app/components/create/cutout-studio";
import { uploadProjectAsset } from "@/lib/create/upload-project-asset";
import { resolveClientDataMode } from "@/lib/create/data-mode";

type Asset = { id: string; url: string; kind: string; alt: string | null };

/**
 * URL field plus the project's photo library and Cutout Studio, so scene layers
 * and foregrounds reuse the shared assets instead of pasted links. Typing a URL
 * still works for hosted files.
 */
export function AssetUrlPicker({ projectId, label, value, onChange, placeholder = "https://… or /path" }: {
  projectId?: string;
  label: string;
  value: string;
  onChange: (url: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [assets, setAssets] = useState<Asset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cutout, setCutout] = useState<string | null>(null);

  async function load() {
    if (!projectId) return;
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(typeof data.error === "string" ? data.error : "Could not load your library."); return; }
      setAssets((Array.isArray(data.assets) ? data.assets : []).filter((a: Asset) => a.kind !== "video" && a.kind !== "audio"));
    } catch {
      setError("Network error. Your current layer is unchanged.");
    }
  }

  return (
    <div className="block">
      <label className="block">{label}
        <input className="block w-full border p-2" maxLength={500} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
      {projectId ? (
        <div className="mt-1 flex flex-wrap gap-2">
          <button type="button" className="rounded border px-2 py-1" aria-expanded={open} onClick={() => { const next = !open; setOpen(next); if (next) void load(); }}>
            {open ? "Close library" : "Choose from library"}
          </button>
          <button type="button" className="rounded border px-2 py-1" onClick={() => setCutout(value && !value.startsWith("#") ? value : "")}>
            {value ? "Cut out this photo" : "Cut out a photo"}
          </button>
        </div>
      ) : null}
      {open ? (
        <div className="mt-2 rounded border p-2" role="group" aria-label={`${label} library`}>
          {error ? <p role="alert" className="text-red-700">{error}</p> : null}
          {assets === null && !error ? <p role="status">Loading library…</p> : null}
          {assets?.length === 0 ? <p>No photos yet. Upload one in Assets, or cut one out.</p> : null}
          <div className="grid grid-cols-3 gap-1">
            {assets?.map((a) => (
              <button key={a.id} type="button" aria-pressed={a.url === value} aria-label={`Use ${a.alt || "photo"}`}
                className={`aspect-square overflow-hidden rounded border ${a.url === value ? "ring-2 ring-black" : ""}`}
                style={{ background: "repeating-conic-gradient(#e5e5e5 0% 25%, #fff 0% 50%) 50% / 12px 12px" }}
                onClick={() => { onChange(a.url); setOpen(false); }}>
                <img src={a.url} alt="" loading="lazy" className="h-full w-full object-contain" />
              </button>
            ))}
          </div>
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
