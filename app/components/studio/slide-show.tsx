"use client";

import { useEffect, useRef, useState } from "react";
import { exportCanvasToPngDataUrlAsync, updatePage, type CanvasDocument } from "@/lib/studio/canvas-document";

type Props = {
  doc: CanvasDocument;
  resolve: (doc: CanvasDocument) => CanvasDocument;
  activeId: string;
  edit?: (next: CanvasDocument) => void;
};

export function SlideShow({doc, resolve, activeId, edit}: Props) {
  const [showing,setShowing] = useState(false);
  const [index,setIndex] = useState(0);
  const [notes,setNotes] = useState(false);
  const [auto,setAuto] = useState(false);
  const [frame,setFrame] = useState<string | null>(null);
  const [error,setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<number | null>(null);
  const last = doc.pages.length - 1;
  const page = doc.pages[Math.min(index,last)];
  const currentDoc = useRef(doc);
  currentDoc.current = doc;

  useEffect(() => {
    if (!showing) return;
    dialog.current?.showModal();
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.altKey || e.ctrlKey || e.metaKey) return;
      if (["ArrowLeft","ArrowRight","Home","End"].includes(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        setIndex(i => e.key === "Home" ? 0 : e.key === "End" ? last :
          Math.max(0, Math.min(last, i + (e.key === "ArrowRight" ? 1 : -1))));
      }
    };
    window.addEventListener("keydown",key,true);
    return () => window.removeEventListener("keydown",key,true);
  },[showing,last]);

  useEffect(() => {
    if (!showing || !page) return;
    let stale = false;
    setFrame(null);
    setError(false);
    const scale = Math.min(1, 1920/Math.max(page.width,page.height));
    void exportCanvasToPngDataUrlAsync(resolve(currentDoc.current),scale,page.id)
      .then(url => { if (!stale) { setFrame(url); setError(!url); } })
      .catch(() => { if (!stale) setError(true); });
    return () => { stale = true; };
  },[showing,page?.id,page?.width,page?.height,resolve]);

  useEffect(() => {
    if (!showing || !auto || !frame || !page) return;
    if (index >= last) { setAuto(false); return; }
    const timer = window.setTimeout(() => setIndex(index+1), page.durationMs ?? 3000);
    return () => clearTimeout(timer);
  },[showing,auto,frame,index,last,page?.durationMs]);

  if (!page) return null;
  return <>
    <button type="button" onClick={() => {
      setIndex(Math.max(0,doc.pages.findIndex(p => p.id === activeId)));
      setAuto(false); setNotes(false); setShowing(true);
    }}>Present</button>
    <dialog ref={dialog} aria-label="Slide show" className="fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none bg-black text-white backdrop:bg-black"
      onClose={() => { setShowing(false); setFrame(null); }}>
      {showing && <div className="flex h-full flex-col">
        <div className="flex min-h-0 flex-1 items-center justify-center touch-pan-y"
          onTouchStart={e => { touch.current = e.touches.length === 1 ? e.touches[0].clientX : null; }}
          onTouchEnd={e => {
            if (touch.current === null) return;
            const dx = e.changedTouches[0].clientX - touch.current;
            touch.current = null;
            if (Math.abs(dx)>60) setIndex(i => Math.min(last,Math.max(0,i+(dx<0 ? 1 : -1))));
          }}>
          {frame ? <img alt={page.name} src={frame} className="h-full w-full object-contain" /> :
            <p role="status">{error ? "Slide unavailable. Check the source media." : "Preparing slide…"}</p>}
        </div>
        {notes && <label className="p-3">Speaker notes · visible to people with project access
          <textarea value={page.speakerNotes ?? ""} readOnly={!edit} maxLength={4000} aria-label="Speaker notes"
            className="mt-1 block w-full rounded bg-white/10 p-2 text-base"
            onChange={e => edit?.(updatePage(doc,page.id,{speakerNotes:e.currentTarget.value}))} />
        </label>}
        <div className="flex flex-wrap items-center justify-center gap-2 p-2 text-sm [&>button]:rounded [&>button]:bg-white/10 [&>button]:p-3 [&>button:disabled]:opacity-40">
          <button type="button" disabled={index<=0} onClick={() => setIndex(index-1)}>Previous slide</button>
          <span aria-live="polite">{index+1} / {last+1}</span>
          <button type="button" disabled={index>=last} onClick={() => setIndex(index+1)}>Next slide</button>
          <button type="button" disabled={index>=last} onClick={() => setAuto(!auto)}>{auto ? "Pause" : "Auto advance"}</button>
          <button type="button" aria-pressed={notes} onClick={() => { setAuto(false); setNotes(!notes); }}>Notes</button>
          <button type="button" onClick={() => dialog.current?.close()}>Exit show</button>
        </div>
      </div>}
    </dialog>
  </>;
}
