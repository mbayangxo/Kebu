"use client";

import { decodeSelection, encodeSelection, type EditableCutout } from "@/lib/studio/editable-cutout";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  applyMask, featherMask, fullMask, invertMask, keptShare, paintStroke,
  removePlainBackground, wandSelect, workingSize, type Mask,
} from "@/lib/create/cutout-mask";
import { exportAllSubjects, exportSubject, newSubject, nextSubjectId, nextSubjectName, subjectSlug, type ProductSubject } from "@/lib/create/product-photo";
import { checkProductPhotoSubject, checkSubjectOverlaps, mergeProductPhotoReports, type ProductPhotoReport } from "@/lib/create/product-photo-checks";
import { applyBakedOutline, bakedOutlinePadding, DEFAULT_BAKED_OUTLINE_STYLE, type BakedOutlineStyle } from "@/lib/create/baked-outline";

export type CutoutUpload = (file: File) => Promise<{ ok: true; url: string } | { ok: false; error: string }>;
type Tool = "point" | "erase" | "keep" | "wand-remove" | "wand-keep";
type Backdrop = "checker" | "dark" | "pink";
type Loaded = { width: number; height: number; pixels: Uint8ClampedArray; name: string; fromLayer: boolean };

const HISTORY = 24;
const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: "point", label: "Select object", hint: "Click a subject to send this photo to Kebu for selection" },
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

function issueDot(severity: "blocker" | "warning") {
  return severity === "blocker" ? "bg-red-600" : "bg-amber-500";
}

/**
 * Native cutout editor. Pixels never leave the browser until the owner saves.
 * Saving uploads a transparent PNG through the project's normal asset upload,
 * so the result lands in the same library Builder and Studio already use.
 *
 * Multi-subject (Product Photography): one decoded photo can hold several
 * independent masks ("subjects" — e.g. a product and a separate close-up of
 * its label), each with its own undo history and feather. The original
 * single-photo flow is subject #1 and behaves identically — "Save cutout"
 * always saves the active subject, exactly as it always saved the one mask.
 * "Batch export all subjects" is new, and only appears once there is more
 * than one.
 */
export function CutoutStudio({ src, upload, onSaved, onClose, singleOutput = false, savedSelection, layerSource }: {
  savedSelection?: EditableCutout;
  layerSource?: string;
  singleOutput?: boolean;
  src?: string;
  upload: CutoutUpload;
  onSaved: (url: string, selection?: EditableCutout) => void;
  onClose: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<Loaded | null>(null);
  const [subjects, setSubjects] = useState<ProductSubject[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [history, setHistory] = useState<Record<string, Mask[]>>({});
  const [renaming, setRenaming] = useState(false);
  const [tool, setTool] = useState<Tool>("erase");
  const [brush, setBrush] = useState(24);
  const [tolerance, setTolerance] = useState(18);
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [status, setStatus] = useState<{ tone: "neutral" | "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [checkReport, setCheckReport] = useState<ProductPhotoReport | null>(null);
  const [checkedSubjectId, setCheckedSubjectId] = useState<string | null>(null);
  // D79: a real, discoverable, portable outline for any cutout saved from here — baked
  // directly into the exported pixels (see lib/create/baked-outline.ts), since this
  // panel's output can land anywhere a plain image works, with no shared SVG-filter
  // rendering surface to hook into generically the way the May Lècor hero's layers do.
  const [outline, setOutline] = useState<BakedOutlineStyle>(DEFAULT_BAKED_OUTLINE_STYLE);
  const stroke = useRef<{ last: { x: number; y: number }; draft: Mask; before: Mask; id: string } | null>(null);

  const active = subjects.find((s) => s.id === activeId) ?? null;
  const mask = active?.mask ?? null;
  const feather = active?.feather ?? 1;
  const activeHistory = activeId ? (history[activeId] ?? []) : [];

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
      const id = nextSubjectId([]);
      const subject = newSubject(id, nextSubjectName([]), size.width, size.height);
      if (!revoke && savedSelection) {
        try {
          subject.mask = await decodeSelection(savedSelection, size.width, size.height);
          subject.feather = savedSelection.feather;
        } catch {
          setStatus({ tone: "error", text: "The saved mask no longer matches this photo. Close to keep your saved work or choose a replacement file." });
          return;
        }
      }
      setImage({ width: size.width, height: size.height, pixels, name, fromLayer: !revoke });
      setSubjects([subject]);
      setActiveId(id);
      setHistory({});
      setCheckReport(null);
      setCheckedSubjectId(null);
      setStatus(size.scale < 1
        ? { tone: "neutral", text: `Working at ${size.width}×${size.height}px. Your saved cutout uses this size.` }
        : null);
    } catch {
      setStatus({ tone: "error", text: "This photo couldn't be opened. Try a JPG, PNG or WebP file." });
    } finally {
      if (revoke) URL.revokeObjectURL(revoke);
    }
  }, [savedSelection]);

  useEffect(() => {
    if (!src) return;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void decode(src, fileName(src)); });
    return () => { cancelled = true; };
  }, [src, decode]);

  // Draw the active subject's masked photo. Feather is only applied to the
  // preview and the export, so painting stays crisp and fast.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image || !mask) return;
    canvas.width = image.width;
    canvas.height = image.height;
    const soft = feather ? featherMask(mask, image.width, image.height, feather) : mask;
    const masked = applyMask(image.pixels, soft);
    // Preview the real outline that will be baked at save time, not just a plain cutout
    // the customer has to imagine — the whole point of making it discoverable.
    const withOutline = outline.enabled ? applyBakedOutline(masked, image.width, image.height, outline) : masked;
    canvas.getContext("2d")?.putImageData(new ImageData(withOutline as Uint8ClampedArray<ArrayBuffer>, image.width, image.height), 0, 0);
  }, [image, mask, feather, outline]);

  const commit = useCallback((next: Mask) => {
    if (!active) return;
    const id = active.id;
    setHistory((h) => ({ ...h, [id]: [...(h[id] ?? []).slice(-(HISTORY - 1)), active.mask] }));
    setSubjects((ss) => ss.map((s) => (s.id === id ? { ...s, mask: next } : s)));
  }, [active]);
  const undo = useCallback(() => {
    if (!active) return;
    const id = active.id;
    const h = history[id] ?? [];
    if (!h.length) return;
    const prev = h[h.length - 1];
    setSubjects((ss) => ss.map((s) => (s.id === id ? { ...s, mask: prev } : s)));
    setHistory((hh) => ({ ...hh, [id]: h.slice(0, -1) }));
  }, [active, history]);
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
  const selection = useRef<AbortController | null>(null);
  useEffect(() => () => { selection.current?.abort(); }, [image, active]);
  async function selectSubject(mode: "portrait" | "point" | "salient", at?: { x: number; y: number }) {
    if (!image || !active || busy || selection.current) return;
    const controller = new AbortController();
    selection.current = controller;
    setBusy(true);
    setStatus({ tone: "neutral", text: "Selecting subject…" });
    try {
      const { automaticCutout } = await import("@/lib/create/automatic-cutout");
      const result = await automaticCutout(image, mode, controller.signal, at);
      if (controller.signal.aborted) return;
      if (!keptShare(result)) throw new Error("No subject found. Try clicking the object instead.");
      commit(result);
      setCheckReport(null);
      setStatus({ tone: "success", text: "Selection ready. Refine with Erase or Restore, or undo." });
    } catch (e) {
      setStatus({ tone: "error", text: controller.signal.aborted ? "Selection cancelled." : e instanceof Error ? e.message : "Selection failed." });
    } finally {
      selection.current = null;
      setBusy(false);
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (!image || !active || busy) return;
    const p = point(e);
    if (tool === "point") { void selectSubject("point", p); return; }
    if (tool === "wand-remove" || tool === "wand-keep") {
      commit(wandSelect(image.pixels, image.width, image.height, active.mask, p.x, p.y, tolerance, tool === "wand-keep" ? "keep" : "remove"));
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    const draft = new Uint8Array(active.mask);
    paintStroke(draft, image.width, image.height, p, p, brushRadius(e), tool === "keep");
    stroke.current = { last: p, draft, before: active.mask, id: active.id };
    setSubjects((ss) => ss.map((s) => (s.id === active.id ? { ...s, mask: new Uint8Array(draft) } : s)));
  }
  function onPointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const s = stroke.current;
    if (!s || !image) return;
    const p = point(e);
    paintStroke(s.draft, image.width, image.height, s.last, p, brushRadius(e), tool === "keep");
    s.last = p;
    setSubjects((ss) => ss.map((x) => (x.id === s.id ? { ...x, mask: new Uint8Array(s.draft) } : x)));
  }
  function onPointerUp() {
    const s = stroke.current;
    if (!s) return;
    stroke.current = null;
    // The mask already shows the stroke; record the pre-stroke mask for undo.
    setHistory((h) => ({ ...h, [s.id]: [...(h[s.id] ?? []).slice(-(HISTORY - 1)), s.before] }));
  }

  function autoRemove() {
    if (!image || !active) return;
    const next = removePlainBackground(image.pixels, image.width, image.height, tolerance);
    const share = keptShare(next);
    commit(next);
    setStatus(share > 0.97
      ? { tone: "neutral", text: "No plain backdrop touches the edges of this photo. Use the wand or brush to remove it by hand." }
      : share < 0.02
        ? { tone: "error", text: "That removed almost everything. Lower the tolerance and try again, or undo." }
        : { tone: "success", text: `Backdrop removed. ${Math.round(share * 100)}% of the photo kept. Refine the edges with the brush.` });
  }

  function addSubject() {
    if (!image || !active) return;
    const id = nextSubjectId(subjects);
    const name = nextSubjectName(subjects);
    // Starts as a copy of the active subject's current mask — usually a
    // better starting point than a blank photo, since the backdrop is
    // often already removed; the user then erases away the *other*
    // product(s) left in frame to isolate this one.
    setSubjects((ss) => [...ss, { id, name, mask: new Uint8Array(active.mask), feather: active.feather }]);
    setActiveId(id);
    setCheckReport(null);
  }
  function removeSubject(id: string) {
    if (subjects.length <= 1) return;
    setSubjects((ss) => {
      const next = ss.filter((s) => s.id !== id);
      if (activeId === id) setActiveId(next[0]?.id ?? null);
      return next;
    });
    setHistory((h) => {
      const rest = { ...h };
      delete rest[id];
      return rest;
    });
    if (checkedSubjectId === id) { setCheckReport(null); setCheckedSubjectId(null); }
  }
  function renameActive(name: string) {
    if (!active) return;
    const trimmed = name.trim().slice(0, 60);
    if (!trimmed) return;
    setSubjects((ss) => ss.map((s) => (s.id === active.id ? { ...s, name: trimmed } : s)));
  }

  function checkActiveSubject() {
    if (!image || !active) return;
    const exported = exportSubject(image, active, 4);
    const report = checkProductPhotoSubject({
      subjectId: active.id,
      imageWidth: image.width,
      imageHeight: image.height,
      mask: active.mask,
      exported,
    });
    setCheckReport(report);
    setCheckedSubjectId(active.id);
  }

  async function uploadOneSubject(
    exported: { id: string; name: string; width: number; height: number; pixels: Uint8ClampedArray },
    suffix: string,
  ) {
    const out = document.createElement("canvas");
    out.width = exported.width;
    out.height = exported.height;
    out.getContext("2d")!.putImageData(new ImageData(exported.pixels as Uint8ClampedArray<ArrayBuffer>, exported.width, exported.height), 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("encode");
    return upload(new File([blob], `${image?.name ?? "photo"}${suffix}.png`, { type: "image/png" }));
  }

  /** The crop padding must grow with the outline so a wide/zigzag ring isn't clipped
   *  at the exported image's own edge (same reasoning as the live filter's own
   *  `zigzagPad` — see baked-outline.ts). */
  const exportPadding = Math.max(4, bakedOutlinePadding(outline));
  function bakeIfEnabled<T extends { width: number; height: number; pixels: Uint8ClampedArray }>(exported: T): T {
    if (!outline.enabled) return exported;
    return { ...exported, pixels: applyBakedOutline(exported.pixels, exported.width, exported.height, outline) };
  }

  async function save() {
    if (!image || !active) return;
    const exportedRaw = exportSubject(image, active, exportPadding);
    if (!exportedRaw) { setStatus({ tone: "error", text: "Nothing is left to save. Undo or restore part of the photo first." }); return; }
    const exported = bakeIfEnabled(exportedRaw);
    setBusy(true);
    setStatus({ tone: "neutral", text: "Saving cutout to your library…" });
    try {
      const suffix = subjects.length > 1 ? `-${subjectSlug(active.name)}-cutout` : "-cutout";
      const selection = image.fromLayer && layerSource
        ? { original: layerSource, width: image.width, height: image.height,
            feather: active.feather, gzip: await encodeSelection(active.mask) }
        : undefined;
      const result = await uploadOneSubject(exported, suffix);
      if (!result.ok) { setStatus({ tone: "error", text: result.error }); return; }
      setStatus({ tone: "success", text: "Cutout saved to your library." });
      if (selection) onSaved(result.url, { ...selection, output: result.url });
      else onSaved(result.url);
    } catch {
      setStatus({ tone: "error", text: "The cutout couldn't be saved. Your edits are still here, so try again." });
    } finally {
      setBusy(false);
    }
  }

  async function batchExportAll() {
    if (!image || subjects.length < 2) return;
    const exportedSubjects = exportAllSubjects(image, subjects, 4);
    if (!exportedSubjects.length) { setStatus({ tone: "error", text: "None of the subjects have anything left to export." }); return; }

    // Validate every mask, including completely empty ones omitted by exportAllSubjects.
    const perSubjectReports = subjects.map((subject) =>
      checkProductPhotoSubject({
        subjectId: subject.id,
        imageWidth: image.width,
        imageHeight: image.height,
        mask: subject.mask,
        exported: exportedSubjects.find(e => e.id === subject.id) ?? null,
      }),
    );
    const overlapIssues = checkSubjectOverlaps(exportedSubjects.map((e) => ({ id: e.id, bounds: e.bounds })));
    const combined = mergeProductPhotoReports(perSubjectReports, overlapIssues);
    setCheckReport(combined);
    setCheckedSubjectId(null); // a batch report, not tied to one subject

    if (!combined.ready) {
      const proceed = window.confirm(
        `${combined.totals.blockers} subject(s) have a blocking issue (see the check panel). Export the rest anyway?`,
      );
      if (!proceed) return;
    }

    setBusy(true);
    setStatus({ tone: "neutral", text: `Saving ${exportedSubjects.length} cutouts to your library…` });
    // Every upload happens — and every one of *our own* state updates lands —
    // before any `onSaved` callback fires. Some hosts (the site assets panel,
    // the asset URL picker) close this dialog on the very first `onSaved`
    // call, which would otherwise unmount this component mid-batch.
    const savedUrls: string[] = [];
    let failed = 0, skippedBlocked = subjects.length - exportedSubjects.length;
    try {
      for (let i = 0; i < exportedSubjects.length; i++) {
        const exported = exportedSubjects[i];
        const subjectReport = perSubjectReports[subjects.findIndex(s => s.id === exported.id)];
        if (!subjectReport.ready) { skippedBlocked++; continue; } // never upload a subject with a blocking issue (its mask is effectively empty)
        // Re-crop with outline headroom and bake it in for the actual upload — the quality
        // check above deliberately ran on the plain (padding-4) crop, since the mechanical
        // margin/fringe check is about the segmentation itself, not this decorative ring.
        const subject = subjects.find((s) => s.id === exported.id);
        const forUpload = outline.enabled && subject
          ? bakeIfEnabled(exportSubject(image, subject, exportPadding) ?? exported)
          : exported;
        const result = await uploadOneSubject(forUpload, `-${subjectSlug(exported.name)}-cutout`);
        if (result.ok) savedUrls.push(result.url); else failed++;
      }
    } catch {
      failed++;
    }
    setBusy(false);
    setStatus(
      failed === 0 && skippedBlocked === 0
        ? { tone: "success", text: `${savedUrls.length} cutouts saved to your library.` }
        : failed > 0
          ? { tone: "error", text: `${savedUrls.length} of ${exportedSubjects.length} cutouts saved — ${failed} failed to upload.` }
          : { tone: "success", text: `${savedUrls.length} cutouts saved; ${skippedBlocked} skipped (blocking issue — fix and export again).` },
    );
    for (const url of savedUrls) onSaved(url);
  }

  const pill = (active2: boolean) =>
    `min-h-9 rounded-full px-3 text-[11px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-[#FF6A00] ${active2 ? "bg-black text-white" : "border border-black/15 bg-white text-black/75 hover:border-black/40"}`;
  const wand = tool === "wand-remove" || tool === "wand-keep";
  const reportTitle = useMemo(() => (checkedSubjectId ? subjects.find((s) => s.id === checkedSubjectId)?.name ?? "this subject" : "all subjects"), [checkedSubjectId, subjects]);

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

        <div className="grid min-h-0 flex-1 gap-0 md:grid-cols-[1fr_280px]">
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
            {image ? (
              <section data-cutout-subjects>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-bold">Subjects</span>
                  <button type="button" className="text-[10px] font-bold uppercase text-black/50 hover:text-black" onClick={addSubject}>
                    + Add subject
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {subjects.map((s) => (
                    <span key={s.id} className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        aria-pressed={s.id === activeId}
                        className={pill(s.id === activeId)}
                        onClick={() => { setActiveId(s.id); setRenaming(false); }}
                      >
                        {s.name}
                      </button>
                      {subjects.length > 1 ? (
                        <button
                          type="button"
                          aria-label={`Remove ${s.name}`}
                          className="rounded-full px-1.5 text-black/40 hover:bg-red-50 hover:text-red-600"
                          onClick={() => removeSubject(s.id)}
                        >
                          ×
                        </button>
                      ) : null}
                    </span>
                  ))}
                </div>
                {active ? (
                  renaming ? (
                    <input
                      autoFocus
                      aria-label="Rename this subject"
                      defaultValue={active.name}
                      className="mt-1.5 w-full rounded-lg border px-2 py-1 text-[11px]"
                      onBlur={(e) => { renameActive(e.target.value); setRenaming(false); }}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(false); }}
                    />
                  ) : (
                    <button type="button" className="mt-1.5 text-[10px] text-black/45 underline underline-offset-2" onClick={() => setRenaming(true)}>
                      Rename &quot;{active.name}&quot;
                    </button>
                  )
                ) : null}
              </section>
            ) : null}

            <section>
              <button type="button" className={`${pill(true)} w-full`} disabled={!image} onClick={autoRemove}>Remove plain background</button>
              <p className="mt-1 text-[10px] leading-snug text-black/50">Detects a plain backdrop that touches the photo&apos;s edges. Runs on your device; this isn&apos;t an AI model.</p>
            </section>

            <section className="space-y-2">
              <p className="text-[11px] text-black/60">Automatic selection sends this photo to Kebu for processing.</p>
              <button type="button" className={pill(false)} disabled={!image || busy} onClick={() => selectSubject("portrait")}>Select portrait</button>
              <button type="button" className={pill(false)} disabled={!image || busy} onClick={() => selectSubject("salient")}>Select main subject</button>
              {busy && selection.current && <button type="button" onClick={() => selection.current?.abort()}>Cancel selection</button>}
            </section>
            <fieldset disabled={!image || busy}>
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
              <input
                className="w-full accent-black"
                type="range"
                min={0}
                max={12}
                value={feather}
                onChange={(e) => active && setSubjects((ss) => ss.map((s) => (s.id === active.id ? { ...s, feather: +e.target.value } : s)))}
              />
            </label>

            <div className="flex flex-wrap gap-1.5">
              <button type="button" className={pill(false)} disabled={!activeHistory.length} onClick={undo}>Undo</button>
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

            {image ? (
              <section className="border-t border-black/10 pt-3" data-cutout-outline>
                <label className="mb-1 flex items-center justify-between font-semibold">
                  <span>Outline</span>
                  <input
                    type="checkbox"
                    aria-label="Add an outline to this cutout"
                    checked={outline.enabled}
                    onChange={(e) => setOutline((o) => ({ ...o, enabled: e.target.checked }))}
                  />
                </label>
                <p className="mb-2 text-[10px] text-black/50">
                  Optional — nothing is added unless you turn this on. Follows the real edge of your cutout, baked into the saved PNG so it works anywhere this photo is used.
                </p>
                {outline.enabled ? (
                  <div className="space-y-2">
                    <label className="block">
                      <span className="flex justify-between font-semibold"><span>Thickness</span><span>{outline.width}px</span></span>
                      <input className="w-full accent-black" type="range" min={1} max={24} value={outline.width}
                        onChange={(e) => setOutline((o) => ({ ...o, width: +e.target.value }))} />
                    </label>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Color</span>
                      <input type="color" aria-label="Outline color" value={outline.color}
                        className="h-8 w-12 cursor-pointer rounded border border-black/15"
                        onChange={(e) => setOutline((o) => ({ ...o, color: e.target.value }))} />
                    </div>
                    <div>
                      <p className="mb-1 font-semibold">Pattern</p>
                      <div className="flex gap-1.5">
                        {(["solid", "zigzag"] as const).map((p) => (
                          <button key={p} type="button" aria-pressed={outline.pattern === p} className={pill(outline.pattern === p)}
                            onClick={() => setOutline((o) => ({ ...o, pattern: p }))}>
                            {p === "solid" ? "Solid" : "Zigzag"}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            {image ? (
              <section className="border-t border-black/10 pt-3" data-product-photo-check>
                <div className="mb-1 flex items-center justify-between">
                  <span className="font-bold">Product photo check</span>
                  <button type="button" className="text-[10px] font-bold uppercase text-black/50 hover:text-black" onClick={checkActiveSubject}>
                    Check {active ? `"${active.name}"` : ""}
                  </button>
                </div>
                <p className="text-[10px] text-black/45">A deterministic check for mechanical defects (size, margin, leftover fringe). Never changes anything itself.</p>
                {!singleOutput && subjects.length > 1 ? (
                  <button type="button" disabled={busy} className={`${pill(false)} mt-2 w-full`} onClick={() => void batchExportAll()}>
                    {busy ? "Exporting…" : `Batch export all ${subjects.length} subjects`}
                  </button>
                ) : null}
                {checkReport ? (
                  <div className="mt-2 space-y-1" data-product-photo-report>
                    <p className="font-semibold">
                      {reportTitle}: {checkReport.ready ? "Ready" : "Has blocking issues"} · score {checkReport.score}
                    </p>
                    {checkReport.issues.length === 0 ? (
                      <p className="text-emerald-700">No issues found.</p>
                    ) : (
                      <ul className="space-y-1">
                        {checkReport.issues.map((issue) => (
                          <li key={issue.id} className="flex gap-1.5">
                            <span className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${issueDot(issue.severity)}`} />
                            <span>
                              {issue.message} <span className="text-black/50">{issue.fix}</span>
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </section>
            ) : null}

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
