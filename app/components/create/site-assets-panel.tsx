"use client";

import { useCallback, useEffect, useState } from "react";
import { SiteImageUpload } from "@/app/components/create/site-image-upload";
import { SiteMediaUpload } from "@/app/components/create/site-media-upload";
import { CutoutStudio } from "@/app/components/create/cutout-studio";
import { AssetPromptGenerator } from "@/app/components/create/asset-prompt-generator";
import { uploadProjectAsset } from "@/lib/create/upload-project-asset";
import { resolveClientDataMode } from "@/lib/create/data-mode";
import { isModelAssetUrl } from "@/lib/create/site-asset-upload";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";
import {
  GalaxyEmptyState,
  GalaxyPanelHeader,
  GalaxyStatus,
} from "@/app/components/galaxy/editor-primitives";
import {
  KEBU_ASSET_DRAG_MIME,
  type KebuDragAsset,
} from "@/lib/create/builder-media-drop";

export { KEBU_ASSET_DRAG_MIME, type KebuDragAsset };

type AssetRow = {
  id: string;
  url: string;
  kind: string;
  alt: string | null;
  created_at: string;
};

type StudioLibraryRow = {
  id: string;
  url: string;
  kind: string;
  file_name: string | null;
  mime: string | null;
  created_at: string;
};

function assetMediaKind(kind: string): KebuDragAsset["kind"] {
  if (kind === "video") return "video";
  if (kind === "audio") return "audio";
  return "image";
}

export function SiteAssetsPanel({
  projectId,
  onPickUrl,
  onAddOnSite,
  onPlacePhoto,
}: {
  projectId: string;
  onPickUrl?: (url: string, kind: KebuDragAsset["kind"]) => void;
  /** Add asset to the current page canvas (preferred). */
  onPlacePhoto?: (url: string) => void;
  onAddOnSite?: (asset: KebuDragAsset) => void;
}) {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "image" | "video" | "audio">("all");
  const [uploadExpanded, setUploadExpanded] = useState(false);
  /** null = closed; "" = open with no photo yet (choose from device). */
  const [cutoutSource, setCutoutSource] = useState<string | null>(null);
  const [promptGenOpen, setPromptGenOpen] = useState(false);
  /** URL of the asset currently being restored, or null when idle — one at a time, matching the
   * worker's own single-job-at-a-time capacity gate (lib/create/image-upscale-worker-process.ts). */
  const [restoringUrl, setRestoringUrl] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  /** "site" = this project's own website_assets; "studio" = the shared Kebu Studio library for this project's business/owner. */
  const [source, setSource] = useState<"site" | "studio">("site");
  const [studioAssets, setStudioAssets] = useState<StudioLibraryRow[]>([]);
  const [studioLoaded, setStudioLoaded] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.error === "string" ? data.error : "Could not load assets.");
        setAssets([]);
        return;
      }
      setAssets(Array.isArray(data.assets) ? data.assets : []);
    } catch {
      setError("Network error.");
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const loadStudioLibrary = useCallback(async () => {
    setStudioError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/assets/studio-library`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStudioError(typeof data.error === "string" ? data.error : "Could not load the Studio library.");
        setStudioAssets([]);
        return;
      }
      setStudioAssets(Array.isArray(data.assets) ? data.assets : []);
    } catch {
      setStudioError("Network error.");
    } finally {
      setStudioLoaded(true);
    }
  }, [projectId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (source === "studio" && !studioLoaded) void loadStudioLibrary();
  }, [source, studioLoaded, loadStudioLibrary]);

  function applyAsset(url: string, kind: KebuDragAsset["kind"]) {
    onPickUrl?.(url, kind);
    onAddOnSite?.({ url, kind });
  }

  function onUploaded(url: string, kind: KebuDragAsset["kind"]) {
    void load();
    applyAsset(url, kind);
    setUploadExpanded(false);
  }

  /** Real, locally-run 2x photo restore (no paid API) — calls /api/create/image-restore, then
   * saves the sharper result as a new project asset through the same upload pipeline every other
   * asset goes through (uploadProjectAsset), never a parallel one. */
  async function handleRestore(url: string) {
    setRestoringUrl(url);
    setRestoreError(null);
    try {
      const res = await fetch("/api/create/image-restore", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageUrl: url }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRestoreError(typeof data.advice === "string" ? data.advice : typeof data.error === "string" ? data.error : "Could not restore this photo.");
        return;
      }
      const pngBytes = Uint8Array.from(atob(data.imagePngBase64 as string), (c) => c.charCodeAt(0));
      const file = new File([pngBytes], "restored.png", { type: "image/png" });
      const uploaded = await uploadProjectAsset(projectId, file, "section", resolveClientDataMode());
      if (!uploaded.ok) {
        setRestoreError(uploaded.error);
        return;
      }
      onUploaded(uploaded.url, "image");
    } catch {
      setRestoreError("Network error while restoring this photo.");
    } finally {
      setRestoringUrl(null);
    }
  }

  const visible = assets.filter((a) => {
    if (isModelAssetUrl(a.url)) return filter === "all";
    const k = assetMediaKind(a.kind);
    return filter === "all" || filter === k;
  });

  return (
    <div>
      <GalaxyPanelHeader
        eyebrow="Library"
        title="Assets"
        description="Upload once. Add files directly to the canvas or reuse them anywhere on the site."
      />
      <div className="space-y-3 p-3">
      {/* Upload section — collapsed by default to keep library front-and-center */}
      <div className="rounded-lg overflow-hidden" style={{ border: `1px solid ${BUILDER.border}` }}>
        <button
          type="button"
          className="flex min-h-9 w-full items-center justify-between px-3 py-2 text-[10px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
          style={{ color: BUILDER.ink, background: BUILDER.surfaceMuted }}
          onClick={() => setUploadExpanded((v) => !v)}
        >
          <span>+ Upload new file</span>
          <svg className={`h-3 w-3 transition-transform ${uploadExpanded?"rotate-180":""}`} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden><path d="m4 6 4 4 4-4" strokeLinecap="round" strokeLinejoin="round"/></svg>
        </button>
        {uploadExpanded ? (
          <div className="px-3 pb-3 pt-2 space-y-2">
            <p className="text-[10px] leading-relaxed" style={{ color: BUILDER.muted }}>
              Drag a file onto the page or tap <strong>Add</strong>. Images become editable canvas objects when the current design supports freeform editing. Already generated a photo somewhere else (Midjourney, another AI tool)? Upload it here the same way — it goes through the exact same cutout, outline and layering tools as any other photo.
            </p>
            <SiteImageUpload
              projectId={projectId}
              kind="section"
              value=""
              onChange={(url) => onUploaded(url, "image")}
              label="Photo / cutout / logo"
            />
            <button
              type="button"
              className="w-full rounded-lg border px-3 py-2 text-left text-[10px] font-semibold"
              style={{ borderColor: BUILDER.border, color: BUILDER.ink }}
              onClick={() => setCutoutSource("")}
            >
              ✂ Cut out a photo from your device
            </button>
            <button
              type="button"
              className="w-full rounded-lg border px-3 py-2 text-left text-[10px] font-semibold"
              style={{ borderColor: BUILDER.border, color: BUILDER.ink }}
              onClick={() => setPromptGenOpen(true)}
            >
              ✨ Need a photo you don&apos;t have? Generate a prompt for it
            </button>
            <SiteMediaUpload
              projectId={projectId}
              kind="video"
              value=""
              onChange={(url) => onUploaded(url, "video")}
              label="Video"
              showPreview={false}
            />
            <SiteMediaUpload
              projectId={projectId}
              kind="audio"
              value=""
              onChange={(url) => onUploaded(url, "audio")}
              label="Audio / music"
              showPreview={false}
            />
          </div>
        ) : null}
      </div>

      {/* Source toggle — this project's own uploads, or the shared Studio library for its business/owner */}
      <div className="flex gap-1" role="tablist" aria-label="Asset source">
        {(
          [
            ["site", "This site"],
            ["studio", "Studio library"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={source === id}
            className="min-h-8 flex-1 rounded-md px-2.5 py-1 text-[9px] font-bold uppercase tracking-wide outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
            style={{
              background: source === id ? BUILDER.action : BUILDER.surfaceMuted,
              color: source === id ? BUILDER.onAction : BUILDER.muted,
              border: `1px solid ${BUILDER.border}`,
            }}
            onClick={() => setSource(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {source === "site" ? (
        <>
      {/* Filter tabs */}
      <div className="flex gap-1">
        {(
          [
            ["all", "All"],
            ["image", "Photos"],
            ["video", "Video"],
            ["audio", "Audio"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className="min-h-8 rounded-md px-2.5 py-1 text-[9px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00]"
            style={{
              background: filter === id ? BUILDER.action : BUILDER.surface,
              color: filter === id ? BUILDER.onAction : BUILDER.muted,
              border: `1px solid ${BUILDER.border}`,
            }}
            onClick={() => setFilter(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? <GalaxyStatus tone="neutral">Loading assets…</GalaxyStatus> : null}
      {error ? <GalaxyStatus tone="error">{error}</GalaxyStatus> : null}
      {restoringUrl ? <GalaxyStatus tone="neutral">Restoring photo — this can take a minute or two…</GalaxyStatus> : null}
      {restoreError ? <GalaxyStatus tone="error">{restoreError}</GalaxyStatus> : null}

      {visible.length > 0 ? (
        <div className="grid grid-cols-2 gap-2">
          {visible.map((a) => {
            const kind = assetMediaKind(a.kind);
            if (isModelAssetUrl(a.url)) {
              // GLB models are used from a scene's "3D model" field, not dropped on the page.
              return (
                <div key={a.id} className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center"
                  style={{ borderColor: BUILDER.border, background: BUILDER.surface, color: BUILDER.ink }}>
                  <span className="text-[18px]" aria-hidden>◆</span>
                  <span className="text-[9px] font-bold uppercase tracking-wider">3D model</span>
                  <button type="button" className="text-[9px] underline" onClick={() => void navigator.clipboard?.writeText(a.url)}>Copy link</button>
                </div>
              );
            }
            return (
              <div
                key={a.id}
                className="overflow-hidden rounded-xl border"
                style={{ borderColor: BUILDER.border, background: BUILDER.surface }}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    KEBU_ASSET_DRAG_MIME,
                    JSON.stringify({ url: a.url, kind } satisfies KebuDragAsset),
                  );
                  e.dataTransfer.setData("text/uri-list", a.url);
                  e.dataTransfer.effectAllowed = "copy";
                }}
              >
                <div className="relative aspect-square bg-black/5">
                  {kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={a.url} alt={a.alt ?? ""} loading="lazy" decoding="async" className="h-full w-full object-cover pointer-events-none" />
                  ) : kind === "video" ? (
                     
                    <video src={a.url} className="h-full w-full object-cover pointer-events-none" muted />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <span className="text-[10px] font-bold uppercase tracking-wider opacity-40">♪ Audio</span>
                    </div>
                  )}
                  <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[8px] font-bold uppercase text-white">
                    {kind}
                  </span>
                </div>
                {kind === "image" && onPlacePhoto && <button type="button" className="w-full min-h-11 text-xs font-semibold" onClick={() => onPlacePhoto(a.url)}>Place on canvas</button>}
                <div className="flex gap-1 p-1.5">
                  <button
                    type="button"
                    className="flex-1 rounded-full py-1 text-[9px] font-bold uppercase tracking-wider text-white"
                    style={{ background: BUILDER.action, color: BUILDER.onAction }}
                    onClick={() => applyAsset(a.url, kind)}
                  >
                    Add
                  </button>
                  {kind === "image" ? (
                    <button
                      type="button"
                      aria-label={`Cut out ${a.alt || "this photo"}`}
                      className="rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-wider"
                      style={{ borderColor: BUILDER.border, color: BUILDER.ink }}
                      onClick={() => setCutoutSource(a.url)}
                    >
                      Cut out
                    </button>
                  ) : null}
                  {kind === "image" ? (
                    <button
                      type="button"
                      aria-label={`Restore ${a.alt || "this photo"}`}
                      disabled={restoringUrl !== null}
                      className="rounded-full border px-2 py-1 text-[9px] font-bold uppercase tracking-wider disabled:opacity-50"
                      style={{ borderColor: BUILDER.border, color: BUILDER.ink }}
                      onClick={() => void handleRestore(a.url)}
                    >
                      {restoringUrl === a.url ? "Restoring…" : "Restore"}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : !loading ? (
        <GalaxyEmptyState
          title="Your library is empty"
          detail="Upload a photo, video, logo, or song above. It will stay available for this site."
        />
      ) : null}
        </>
      ) : (
        <>
          {studioError ? <GalaxyStatus tone="error">{studioError}</GalaxyStatus> : null}
          {!studioLoaded ? <GalaxyStatus tone="neutral">Loading your Studio library…</GalaxyStatus> : null}
          {studioLoaded && studioAssets.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {studioAssets.map((a) => {
                const kind = assetMediaKind(a.kind);
                return (
                  <div
                    key={a.id}
                    className="overflow-hidden rounded-xl border"
                    style={{ borderColor: BUILDER.border, background: BUILDER.surface }}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        KEBU_ASSET_DRAG_MIME,
                        JSON.stringify({ url: a.url, kind } satisfies KebuDragAsset),
                      );
                      e.dataTransfer.setData("text/uri-list", a.url);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                  >
                    <div className="relative aspect-square bg-black/5">
                      {kind === "image" ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.url} alt={a.file_name ?? ""} loading="lazy" decoding="async" className="h-full w-full object-cover pointer-events-none" />
                      ) : kind === "video" ? (
                        <video src={a.url} className="h-full w-full object-cover pointer-events-none" muted />
                      ) : (
                        <div className="flex h-full items-center justify-center">
                          <span className="text-[10px] font-bold uppercase tracking-wider opacity-40">♪ Audio</span>
                        </div>
                      )}
                      <span className="absolute left-1 top-1 rounded bg-black/60 px-1.5 py-0.5 text-[8px] font-bold uppercase text-white">
                        {kind}
                      </span>
                    </div>
                    {kind === "image" && onPlacePhoto && <button type="button" className="w-full min-h-11 text-xs font-semibold" onClick={() => onPlacePhoto(a.url)}>Place on canvas</button>}
                    <div className="flex gap-1 p-1.5">
                      <button
                        type="button"
                        className="flex-1 rounded-full py-1 text-[9px] font-bold uppercase tracking-wider text-white"
                        style={{ background: BUILDER.action, color: BUILDER.onAction }}
                        onClick={() => applyAsset(a.url, kind)}
                      >
                        Add
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : studioLoaded ? (
            <GalaxyEmptyState
              title="No shared Studio uploads yet"
              detail="Files uploaded in Kebu Studio for this Kebu space will show up here too — one library, not two."
            />
          ) : null}
        </>
      )}
      </div>
      {cutoutSource !== null ? (
        <CutoutStudio
          src={cutoutSource || undefined}
          upload={(file) => uploadProjectAsset(projectId, file, "section", resolveClientDataMode())}
          onClose={() => setCutoutSource(null)}
          onSaved={(url) => {
            setCutoutSource(null);
            onUploaded(url, "image");
          }}
        />
      ) : null}
      {promptGenOpen ? (
        <AssetPromptGenerator
          availablePhotos={assets.filter((a) => a.kind === "image").map((a) => ({ url: a.url, alt: a.alt }))}
          onClose={() => setPromptGenOpen(false)}
        />
      ) : null}
    </div>
  );
}
