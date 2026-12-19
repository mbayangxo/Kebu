"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  applyMask, cropRgba, featherMask, fullMask, invertMask, keptShare, paintStroke,
  removePlainBackground, visibleBounds, wandSelect, workingSize, type Mask,
} from "@/lib/create/cutout-mask";

export type CutoutUpload = (file: File) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
type Tool = "erase" | "keep" | "wand-remove" | "wand-keep";
type Backdrop = "checker" | "dark" | "pink";
type Loaded = { width: number; height: number; pixels: Uint8ClampedArray; name: string };

const HISTORY = 24;
const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: "erase", label: "Erase", hint: "Paint over areas to remove" },
  { id: "keep", label: "Restore", hint: "Paint back parts of the subject" },
  { id: "wand-remove", label: "Wand remove", hint: "Click a color area to remove it" },
  { id: "wand-keep", label: "Wand restore", hint: "Click a removed area to bring it back" },
];
const BACKDROPS: Record<Backdrop, string> = {
  checker: "repeating-conic-gradient(#d8d8d8 0% 25%, #ffffff 0% 50%) 50% / 20px 20px",
  dark: "#151515",
  pink: "#f7b6cf",
};

function fileName(source: string) {
  const base = source.split(/[?#]/)[0].split("/").pop() || "photo";
  return base.replace(/\.[a-z0-9]+$/i, "").replace(/[^a-z0-9_-]+/gi, "-").slice(0, 60) || "photo";
}

/**
 * Native cutout editor. Pixels never leave the browser until the owner saves.
 * Saving uploads one transparent PNG through the project's normal asset upload,
 * so the result lands in the same library Builder and Studio already use.
 */
export function CutoutStudio({ src, upload, onSaved, onClose }: {
  src?: string;
  upload: CutoutUpload;
  onSaved: (url: string) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<Loaded | null>(null);
  const [mask, setMask] = useState<Mask | null>(null);
  const [history, setHistory] = useState<Mask[]>([]);
  const [tool, setTool] = useState<Tool>("erase");
  const [brush, setBrush] = useState(24);
  const [tolerance, setTolerance] = useState(18);
  const [feather, setFeather] = useState(1);
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [status, setStatus] = useState<{ tone: "neutral" | "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const stroke = useRef<{ last: { x: number; y: number }; draft: Mask; before: Mask } | null>(null);

  const decode = useCallback(async (source: string, name: string, revoke?: string) => {
    setStatus({ tone: "neutral", text: "Opening photo…" });
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.decoding = "async";
      img.src = source;
      await img.decode();
      const size = workingSize(img.naturalWidth, img.naturalHeight);
      const work = document.createElement("canvas");
      work.width = size.width;
      work.height = size.height;
      const ctx = work.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(img, 0, 0, size.width, size.height);
      let pixels: Uint8ClampedArray;
      try {
        pixels = ctx.getImageData(0, 0, size.width, size.height).data;
      } catch {
        setStatus({ tone: "error", text: "This photo is hosted somewhere that blocks editing. Choose the original file from your device instead." });
        return;
      }
      setImage({ width: size.width, height: size.height, pixels, name });
      setMask(fullMask(size.width, size.height));
      setHistory([]);
      setStatus(size.scale < 1
        ? { tone: "neutral", text: `Working at ${size.width}×${size.height}px. Your saved cutout uses this size.` }
        : null);
    } catch {
      setStatus({ tone: "error", text: "This photo couldn't be opened. Try a JPG, PNG or WebP file." });
    } finally {
      if (revoke) URL.revokeObjectURL(revoke);
    }
  }, []);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void decode(src, fileName(src)); });
    return () => { cancelled = true; };
  }, [src, decode]);

  // Draw the masked photo. Feather is only applied to the preview and the export,
  // so painting stays crisp and fast.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !mask) return;
    canvas.width = image.width;
    canvas.height = image.height;
    const soft = feather ? featherMask(mask, image.width, image.height, feather) : mask;
    canvas.getContext("2d")?.putImageData(new ImageData(applyMask(image.pixels, soft) as Uint8ClampedArray<ArrayBuffer>, image.width, image.height), 0, 0);
  }, [image, mask, feather]);

  const commit = useCallback((next: Mask) => {
    if (mask) setHistory((h) => [...h.slice(-(HISTORY - 1)), mask]);
    setMask(next);
  }, [mask]);
  const undo = useCallback(() => {
    if (!history.length) return;
    setMask(history[history.length - 1]);
    setHistory(history.slice(0, -1));
  }, [history]);
  const undoRef = useRef(undo);
  useEffect(() => { undoRef.current = undo; }, [undo]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.querySelector<HTMLElement>("button, input")?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") { e.preventDefault(); onClose(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undoRef.current(); }
    }
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus?.(); };
  }, [onClose]);

  function point(e: ReactPointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - box.left) / box.width) * (image?.width ?? 1), y: ((e.clientY - box.top) / box.height) * (image?.height ?? 1) };
  }
  // Brush size is set in screen pixels so it feels the same at any zoom.
  function brushRadius(e: ReactPointerEvent<HTMLCanvasElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    return (brush / 2) * ((image?.width ?? box.width) / box.width);
  }
  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!image || !mask || busy) return;
    const p = point(e);
    if (tool === "wand-remove" || tool === "wand-keep") {
      commit(wandSelect(image.pixels, image.width, image.height, mask, p.x, p.y, tolerance, tool === "wand-keep" ? "keep" : "remove"));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const draft = new Uint8Array(mask);
    paintStroke(draft, image.width, image.height, p, p, brushRadius(e), tool === "keep");
    stroke.current = { last: p, draft, before: mask };
    setMask(new Uint8Array(draft));
  }
  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const s = stroke.current;
    if (!s || !image) return;
    const p = point(e);
    paintStroke(s.draft, image.width, image.height, s.last, p, brushRadius(e), tool === "keep");
    s.last = p;
    setMask(new Uint8Array(s.draft));
  }
  function onPointerUp() {
    const s = stroke.current;
    if (!s) return;
    stroke.current = null;
    // The mask already shows the stroke; record the pre-stroke mask for undo.
    setHistory((h) => [...h.slice(-(HISTORY - 1)), s.before]);
  }

  function autoRemove() {
    if (!image || !mask) return;
    const next = removePlainBackground(image.pixels, image.width, image.height, tolerance);
    const share = keptShare(next);
    commit(next);
    setStatus(share > 0.97
      ? { tone: "neutral", text: "No plain backdrop touches the edges of this photo. Use the wand or brush to remove it by hand." }
      : share < 0.02
        ? { tone: "error", text: "That removed almost everything. Lower the tolerance and try again, or undo." }
        : { tone: "success", text: `Backdrop removed. ${Math.round(share * 100)}% of the photo kept. Refine the edges with the brush.` });
  }

  async function save() {
    if (!image || !mask) return;
    const soft = feather ? featherMask(mask, image.width, image.height, feather) : mask;
    const cut = applyMask(image.pixels, soft);
    const bounds = visibleBounds(cut, image.width, image.height, 4);
    if (!bounds) { setStatus({ tone: "error", text: "Nothing is left to save. Undo or restore part of the photo first." }); return; }
    setBusy(true);
    setStatus({ tone: "neutral", text: "Saving cutout to your library…" });
    try {
      const out = document.createElement("canvas");
      out.width = bounds.width;
      out.height = bounds.height;
      out.getContext("2d")!.putImageData(new ImageData(cropRgba(cut, image.width, bounds) as Uint8ClampedArray<ArrayBuffer>, bounds.width, bounds.height), 0, 0);
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("encode");
      const result = await upload(new File([blob], `${image.name}-cutout.png`, { type: "image/png" }));
      if (!result.ok) { setStatus({ tone: "error", text: result.error }); return; }
      setStatus({ tone: "success", text: "Cutout saved to your library." });
      onSaved(result.url);
    } catch {
      setStatus({ tone: "error", text: "The cutout couldn't be saved. Your edits are still here, so try again." });
    } finally {
      setBusy(false);
    }
  }

  const pill = (active: boolean) =>
    `min-h-9 rounded-full px-3 text-[11px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00] ${active ? "bg-black text-white" : "border border-black/15 bg-white text-black/75 hover:border-black/40"}`;
  const wand = tool === "wand-remove" || tool === "wand-keep";

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/55 p-2 sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="cutout-title" data-cutout-studio
        className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white text-black shadow-2xl">
        <header className="flex items-center justify-between gap-3 border-b border-black/10 px-4 py-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-black/45">Image Studio</p>
            <h2 id="cutout-title" className="text-base font-bold">Cut out a photo</h2>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" className={pill(false)} onClick={onClose}>Cancel</button>
            <button type="button" className={pill(true)} disabled={!image || busy} onClick={() => void save()}>
              {busy ? "Saving…" : "Save cutout"}
            </button>
          </div>
        </header>

        <div className="grid min-h-0 flex-1 gap-0 md:grid-cols-[1fr_260px]">
          <div className="flex min-h-[280px] items-center justify-center overflow-auto p-3" style={{ background: BACKDROPS[backdrop] }}>
            {image ? (
              <canvas
                ref={canvasRef}
                aria-label="Cutout canvas. Use the tools to remove or restore areas."
                className="h-auto touch-none select-none"
                // Fill the stage (small photos scale up) while keeping the full photo in view.
                style={{ cursor: wand ? "crosshair" : "cell", aspectRatio: `${image.width} / ${image.height}`, width: `min(100%, calc(62vh * ${image.width / image.height}))` }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
            ) : (
              <div className="max-w-xs rounded-xl bg-white/90 p-5 text-center text-sm">
                <p className="font-semibold">Choose a photo to cut out</p>
                <p className="mt-1 text-xs text-black/55">Portraits on a plain wall or sky work best with automatic removal.</p>
                <button type="button" className={`${pill(true)} mt-3`} onClick={() => fileRef.current?.click()}>Choose photo</button>
              </div>
            )}
          </div>

          <aside className="flex flex-col gap-4 overflow-y-auto border-t border-black/10 p-4 text-xs md:border-l md:border-t-0">
            <section>
              <button type="button" className={`${pill(true)} w-full`} disabled={!image} onClick={autoRemove}>Remove plain background</button>
              <p className="mt-1 text-[10px] leading-snug text-black/50">Detects a plain backdrop that touches the photo&apos;s edges. Runs on your device; this isn&apos;t an AI model.</p>
            </section>

            <fieldset disabled={!image}>
              <legend className="mb-2 font-bold">Tool</legend>
              <div className="grid grid-cols-2 gap-1.5">
                {TOOLS.map((t) => (
                  <button key={t.id} type="button" aria-pressed={tool === t.id} title={t.hint} className={pill(tool === t.id)} onClick={() => setTool(t.id)}>{t.label}</button>
                ))}
              </div>
              <p className="mt-1 text-[10px] text-black/50" aria-live="polite">{TOOLS.find((t) => t.id === tool)?.hint}</p>
            </fieldset>

            <label className="block">
              <span className="flex justify-between font-semibold"><span>{wand ? "Wand" : "Backdrop"} tolerance</span><span>{tolerance}</span></span>
              <input className="w-full accent-black" type="range" min={1} max={60} value={tolerance} onChange={(e) => setTolerance(+e.target.value)} />
            </label>
            <label className="block">
              <span className="flex justify-between font-semibold"><span>Brush size</span><span>{brush}px</span></span>
              <input className="w-full accent-black" type="range" min={4} max={120} value={brush} onChange={(e) => setBrush(+e.target.value)} />
            </label>
            <label className="block">
              <span className="flex justify-between font-semibold"><span>Soften edge</span><span>{feather}px</span></span>
              <input className="w-full accent-black" type="range" min={0} max={12} value={feather} onChange={(e) => setFeather(+e.target.value)} />
            </label>

            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={pill(false)} disabled={!history.length} onClick={undo}>Undo</button>
              <button type="button" className={pill(false)} disabled={!mask} onClick={() => mask && commit(invertMask(mask))}>Invert</button>
              <button type="button" className={pill(false)} disabled={!image} onClick={() => image && commit(fullMask(image.width, image.height))}>Reset</button>
              <button type="button" className={pill(false)} onClick={() => fileRef.current?.click()}>Other photo</button>
            </div>

            <div>
              <p className="mb-1 font-semibold">Preview on</p>
              <div className="flex gap-1.5">
                {(["checker", "dark", "pink"] as const).map((b) => (
                  <button key={b} type="button" aria-pressed={backdrop === b} aria-label={`Preview on ${b === "checker" ? "transparency grid" : b}`}
                    className={`h-8 w-8 rounded-full border-2 ${backdrop === b ? "border-black" : "border-black/15"}`} style={{ background: BACKDROPS[b] }} onClick={() => setBackdrop(b)} />
                ))}
              </div>
            </div>

            {status ? (
              <p role={status.tone === "error" ? "alert" : "status"} data-cutout-status={status.tone}
                className={`rounded-lg border px-2.5 py-2 text-[11px] ${status.tone === "error" ? "border-red-200 bg-red-50 text-red-800" : status.tone === "success" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-black/10 bg-black/[.03] text-black/60"}`}>
                {status.text}
              </p>
            ) : null}
          </aside>
        </div>
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label="Choose a photo to cut out"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) { const url = URL.createObjectURL(file); void decode(url, fileName(file.name), url); }
          }} />
      </div>
    </div>
  );
}
