"use client";

import { useEffect, useState, type RefObject } from "react";
import type { ImmersiveSpace } from "@/lib/create/immersive-space";
import type { SpaceStageHandle, StillRequest, VideoResult } from "@/app/components/create/immersive-space-stage";

const SIZES = [
  { id: "desktop", label: "Desktop 16:9", w: 1920, h: 1080 },
  { id: "mobile", label: "Mobile 9:16", w: 1080, h: 1920 },
  { id: "square", label: "Square 1:1", w: 1080, h: 1080 },
  { id: "portrait", label: "Social 4:5", w: 1080, h: 1350 },
  { id: "wide", label: "Banner 3:1", w: 2400, h: 800 },
] as const;

type Render = { key: string; label: string; url: string; blob: Blob; width: number; height: number; stopId?: string; orientation: "landscape" | "portrait"; saved?: string; note?: string };
const ext = (t: string) => (t === "image/png" ? "png" : t === "image/jpeg" ? "jpg" : "webp");

const VIDEO_SIZES = [
  { id: "desktop", label: "Desktop 16:9", w: 1280, h: 720 },
  { id: "mobile", label: "Mobile 9:16", w: 720, h: 1280 },
  { id: "square", label: "Square 1:1", w: 1080, h: 1080 },
] as const;

type Video = { key: string; url: string; blob: Blob; width: number; height: number; mimeType: string; durationMs: number; saved?: string };

/**
 * Still renders of a 3D space, in the editor: any view or chapter at any
 * size and aspect, transparent product renders, desktop + mobile pairs,
 * download, save to the site's library, and one-click lightweight stills for
 * visitors without 3D (saved on the space, shown in its light view).
 */
export function SpaceRenderPanel({ api, space, currentStop, projectId, onPatch, onUpload, uploadLabel }: {
  api: RefObject<SpaceStageHandle | null>;
  space: ImmersiveSpace;
  currentStop: number;
  projectId?: string;
  /** Builder-only: saves `space.stills` back onto a saved project. Unused (never called) when `onUpload` is provided instead of `projectId` — there is no "site" to attach a light view to. */
  onPatch?: (space: ImmersiveSpace) => void;
  /**
   * Overrides how a single render is saved, for a caller with no Builder
   * `projectId` (e.g. Studio, which has no site-asset library to attach to)
   * — the exact same render pipeline and controls, pointed at a different
   * save path instead of a second, duplicated panel. When provided, the
   * per-render save button is enabled without `projectId`; "Make
   * light-view stills" stays Builder-only (it needs a saved project's own
   * `space.stills` to write into, which doesn't exist for a one-off
   * render), so it's unaffected and still requires `projectId`.
   */
  onUpload?: (r: { blob: Blob; label: string }) => Promise<string>;
  /** Label for the per-render save button when `onUpload` is used. Defaults to Builder's own wording. */
  uploadLabel?: string;
}) {
  const [size, setSize] = useState<string>("desktop");
  const [w, setW] = useState(1920);
  const [h, setH] = useState(1080);
  const [view, setView] = useState<string>("current");
  const [transparent, setTransparent] = useState(false);
  const [hideRoom, setHideRoom] = useState(false);
  const [screens, setScreens] = useState(true);
  const [type, setType] = useState<"image/webp" | "image/png" | "image/jpeg">("image/webp");
  const [renders, setRenders] = useState<Render[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const [videoSize, setVideoSize] = useState<string>("desktop");
  const [vw, setVw] = useState(1280);
  const [vh, setVh] = useState(720);
  const [secondsPerStop, setSecondsPerStop] = useState(2);
  const [video, setVideo] = useState<Video | null>(null);
  const [videoMessage, setVideoMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  // Free preview URLs when renders are replaced or the panel closes.
  useEffect(() => () => renders.forEach((r) => URL.revokeObjectURL(r.url)), [renders]);
  useEffect(() => () => { if (video) URL.revokeObjectURL(video.url); }, [video]);

  const one = async (req: StillRequest, label: string): Promise<Render> => {
    const out = await api.current?.renderStill(req);
    if (!out) throw new Error("This browser couldn't render the space. Try again with the 3D view open.");
    const stop = req.stop != null ? space.stops[req.stop] : undefined;
    return {
      key: `${label}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      url: URL.createObjectURL(out.blob),
      blob: out.blob,
      width: out.width,
      height: out.height,
      stopId: stop?.id,
      orientation: out.height > out.width ? "portrait" : "landscape",
      note: out.skippedScreens.length ? `Screen content from other sites can't be drawn into a render (${out.skippedScreens.join(", ")}).` : undefined,
    };
  };

  const go = async (task: string, fn: () => Promise<Render[]>) => {
    setBusy(task);
    setMessage(null);
    try {
      const made = await fn();
      setRenders(made);
      setMessage({ tone: "ok", text: `${made.length} image${made.length === 1 ? "" : "s"} ready.` });
      return made;
    } catch (e) {
      setMessage({ tone: "error", text: e instanceof Error ? e.message : "Render failed." });
      return [];
    } finally { setBusy(null); }
  };

  const base = (): Omit<StillRequest, "width" | "height"> => ({ transparent, hideRoom: transparent && hideRoom, includeScreens: screens, type: transparent && type === "image/jpeg" ? "image/png" : type });
  const views = () => (view === "current" ? [undefined] : view === "all" ? space.stops.map((_, n) => n) : [Number(view)]);
  const labelFor = (stop: number | undefined) => (stop == null ? "Current view" : space.stops[stop]!.title);

  const videoExt = (m: string) => (m.includes("mp4") ? "mp4" : "webm");

  const uploadVideo = async (v: Video): Promise<string> => {
    if (onUpload) return onUpload({ blob: v.blob, label: "Flythrough" });
    if (!projectId) throw new Error("Open this site in Builder to save to its library.");
    const form = new FormData();
    form.append("file", new File([v.blob], `${space.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-flythrough.${videoExt(v.mimeType)}`, { type: v.mimeType }));
    form.append("kind", "section");
    const res = await fetch(`/api/projects/${projectId}/assets/upload`, { method: "POST", body: form, headers: { "X-Kebu-Data-Mode": "normal" } });
    const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !json.url) throw new Error(json.error ?? "Could not save the video.");
    return json.url;
  };

  const recordVideo = async () => {
    setBusy("video");
    setVideoMessage(null);
    try {
      const out: VideoResult | null = await api.current?.recordFlythrough({ width: vw, height: vh, secondsPerStop, fps: 30 }) ?? null;
      if (!out) throw new Error("This browser couldn't record a video. Try again with the 3D view open.");
      setVideo({ key: `video-${Date.now()}`, url: URL.createObjectURL(out.blob), blob: out.blob, width: out.width, height: out.height, mimeType: out.mimeType, durationMs: out.durationMs });
      setVideoMessage({ tone: "ok", text: `Video ready (${Math.round(out.durationMs / 100) / 10}s, ${Math.max(1, Math.round(out.blob.size / 1024))} KB).` });
    } catch (e) {
      setVideoMessage({ tone: "error", text: e instanceof Error ? e.message : "Recording failed." });
    } finally { setBusy(null); }
  };

  const upload = async (r: Render): Promise<string> => {
    if (onUpload) return onUpload({ blob: r.blob, label: r.label });
    if (!projectId) throw new Error("Open this site in Builder to save to its library.");
    const form = new FormData();
    form.append("file", new File([r.blob], `${(space.name + "-" + r.label).replace(/×/g, "x").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${ext(r.blob.type)}`, { type: r.blob.type }));
    form.append("kind", "section");
    const res = await fetch(`/api/projects/${projectId}/assets/upload`, { method: "POST", body: form, headers: { "X-Kebu-Data-Mode": "normal" } });
    const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !json.url) throw new Error(json.error ?? "Could not save the image.");
    return json.url;
  };

  const btn = "rounded border border-white/30 px-2 py-1 disabled:opacity-40";
  const field = "rounded border border-white/30 bg-black/40 px-2 py-1 text-white";

  return (
    <>
    <details className="kebu-space-render" data-testid="space-render">
      <summary>Render stills</summary>
      <div className="kebu-space-render-grid">
        <label>Size
          <select className={field} aria-label="Render size" value={size} onChange={(e) => {
            setSize(e.target.value);
            const p = SIZES.find((x) => x.id === e.target.value);
            if (p) { setW(p.w); setH(p.h); }
          }}>
            {SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            <option value="custom">Custom…</option>
          </select>
        </label>
        <label>Width<input className={field} type="number" min={16} max={4096} aria-label="Render width" value={w} onChange={(e) => { setSize("custom"); setW(Number(e.target.value) || 16); }} /></label>
        <label>Height<input className={field} type="number" min={16} max={4096} aria-label="Render height" value={h} onChange={(e) => { setSize("custom"); setH(Number(e.target.value) || 16); }} /></label>
        <label>View
          <select className={field} aria-label="Render view" value={view} onChange={(e) => setView(e.target.value)}>
            <option value="current">Current view (as framed)</option>
            {space.stops.map((s, n) => <option key={s.id} value={String(n)}>{s.title}{n === currentStop ? " (open)" : ""}</option>)}
            <option value="all">Every chapter</option>
          </select>
        </label>
        <label>Format
          <select className={field} aria-label="Render format" value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            <option value="image/webp">WebP (small)</option><option value="image/png">PNG (lossless)</option><option value="image/jpeg">JPEG</option>
          </select>
        </label>
      </div>
      <div className="kebu-space-render-checks">
        <label><input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} /> Transparent background</label>
        <label><input type="checkbox" checked={hideRoom} disabled={!transparent} onChange={(e) => setHideRoom(e.target.checked)} /> Hide the room (product render)</label>
        <label><input type="checkbox" checked={screens} onChange={(e) => setScreens(e.target.checked)} /> Include screen content</label>
      </div>
      <div className="kebu-space-render-actions">
        <button type="button" className={btn} disabled={!!busy} onClick={() => go("render", async () => {
          const out: Render[] = [];
          for (const v of views()) out.push(await one({ ...base(), width: w, height: h, stop: v }, `${labelFor(v)} ${w}×${h}`));
          return out;
        })}>{busy === "render" ? "Rendering…" : "Render"}</button>
        <button type="button" className={btn} disabled={!!busy} onClick={() => go("pair", async () => {
          const out: Render[] = [];
          for (const v of views()) {
            out.push(await one({ ...base(), width: 1920, height: 1080, stop: v }, `${labelFor(v)} desktop`));
            out.push(await one({ ...base(), width: 1080, height: 1920, stop: v }, `${labelFor(v)} mobile`));
          }
          return out;
        })}>{busy === "pair" ? "Rendering…" : "Desktop + mobile"}</button>
        <button type="button" className={btn} disabled={!!busy || !projectId} title={projectId ? undefined : "Needs a saved site"} onClick={async () => {
          // Lightweight alternative: every chapter, landscape + portrait, small WebP, saved and attached to the space.
          const made = await go("lite", async () => {
            const out: Render[] = [];
            for (let n = 0; n < space.stops.length; n++) {
              out.push(await one({ width: 1280, height: 720, stop: n, includeScreens: true, type: "image/webp", quality: 0.78 }, `${space.stops[n]!.title} light`));
              out.push(await one({ width: 720, height: 1280, stop: n, includeScreens: true, type: "image/webp", quality: 0.78 }, `${space.stops[n]!.title} light mobile`));
            }
            return out;
          });
          if (!made.length) return;
          setBusy("lite");
          try {
            const stills: NonNullable<ImmersiveSpace["stills"]> = { ...(space.stills ?? {}) };
            for (const r of made) {
              const url = await upload(r);
              if (r.stopId) stills[r.stopId] = { ...(stills[r.stopId] ?? {}), [r.orientation]: url };
            }
            onPatch?.({ ...space, stills });
            setMessage({ tone: "ok", text: `Saved ${made.length} light-view stills; visitors without 3D now see them.` });
          } catch (e) {
            setMessage({ tone: "error", text: e instanceof Error ? e.message : "Could not save the stills." });
          } finally { setBusy(null); }
        }}>{busy === "lite" ? "Making light view…" : "Make light-view stills"}</button>
      </div>
      {message ? <p role={message.tone === "error" ? "alert" : "status"}>{message.text}</p> : null}
      {renders.length ? (
        <ul className="kebu-space-render-list">
          {renders.map((r) => (
            <li key={r.key} data-testid="space-render-item">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={r.url} alt={r.label} />
              <span>{r.label} · {r.width}×{r.height} · {Math.max(1, Math.round(r.blob.size / 1024))} KB</span>
              {r.note ? <small>{r.note}</small> : null}
              <span className="kebu-space-render-row">
                <a className={btn} href={r.url} download={`${(space.name + "-" + r.label).replace(/×/g, "x").toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${ext(r.blob.type)}`}>Download</a>
                <button type="button" className={btn} disabled={(!projectId && !onUpload) || !!r.saved || !!busy} onClick={async () => {
                  setBusy("save");
                  try {
                    const url = await upload(r);
                    setRenders((all) => all.map((x) => (x.key === r.key ? { ...x, saved: url } : x)));
                    setMessage({ tone: "ok", text: onUpload ? "Saved." : "Saved to this site's library." });
                  } catch (e) { setMessage({ tone: "error", text: e instanceof Error ? e.message : "Could not save." }); }
                  finally { setBusy(null); }
                }}>{r.saved ? "Saved" : (uploadLabel ?? "Save to library")}</button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </details>
    <details className="kebu-space-render" data-testid="space-video-render">
      <summary>Record a flythrough video</summary>
      <div className="kebu-space-render-grid">
        <label>Size
          <select className={field} aria-label="Video size" value={videoSize} onChange={(e) => {
            setVideoSize(e.target.value);
            const p = VIDEO_SIZES.find((x) => x.id === e.target.value);
            if (p) { setVw(p.w); setVh(p.h); }
          }}>
            {VIDEO_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            <option value="custom">Custom…</option>
          </select>
        </label>
        <label>Width<input className={field} type="number" min={16} max={1920} aria-label="Video width" value={vw} onChange={(e) => { setVideoSize("custom"); setVw(Number(e.target.value) || 16); }} /></label>
        <label>Height<input className={field} type="number" min={16} max={1920} aria-label="Video height" value={vh} onChange={(e) => { setVideoSize("custom"); setVh(Number(e.target.value) || 16); }} /></label>
        <label>Seconds per chapter<input className={field} type="number" min={0.5} max={10} step={0.5} aria-label="Seconds per chapter" value={secondsPerStop} onChange={(e) => setSecondsPerStop(Number(e.target.value) || 2)} /></label>
      </div>
      <p><small>Flies through every chapter in order, using the same camera motion as the live site. Captures the 3D view only (not chapter text or the Previous/Next controls, and not live screen content). Saved as WebM.</small></p>
      <div className="kebu-space-render-actions">
        <button type="button" className={btn} disabled={!!busy} onClick={recordVideo}>{busy === "video" ? "Recording…" : "Record flythrough"}</button>
      </div>
      {videoMessage ? <p role={videoMessage.tone === "error" ? "alert" : "status"}>{videoMessage.text}</p> : null}
      {video ? (
        <div className="kebu-space-render-list" data-testid="space-video-item">
          <video src={video.url} controls width={Math.min(480, video.width)} />
          <span>Flythrough · {video.width}×{video.height} · {Math.round(video.durationMs / 100) / 10}s · {Math.max(1, Math.round(video.blob.size / 1024))} KB</span>
          <span className="kebu-space-render-row">
            <a className={btn} href={video.url} download={`${space.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-flythrough.${videoExt(video.mimeType)}`}>Download</a>
            <button type="button" className={btn} disabled={(!projectId && !onUpload) || !!video.saved || !!busy} onClick={async () => {
              setBusy("save-video");
              try {
                const url = await uploadVideo(video);
                setVideo((v) => (v ? { ...v, saved: url } : v));
                setVideoMessage({ tone: "ok", text: onUpload ? "Saved." : "Saved to this site's library." });
              } catch (e) { setVideoMessage({ tone: "error", text: e instanceof Error ? e.message : "Could not save." }); }
              finally { setBusy(null); }
            }}>{video.saved ? "Saved" : (uploadLabel ?? "Save to library")}</button>
          </span>
        </div>
      ) : null}
    </details>
    </>
  );
}
