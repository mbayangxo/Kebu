"use client";

import { useState } from "react";
import type { StudioComposition } from "@/lib/studio/composition";
import { mergeTimeline, timelineContext, timelinePatch, type TimelineState } from "@/lib/yande/timeline-edit";

export function YandeTimeline({ comp, id, apply }: {
  comp: StudioComposition;
  id: string;
  apply: (next: StudioComposition) => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [review, setReview] = useState<{
    original: StudioComposition;
    next: StudioComposition;
    frames: TimelineState["frames"];
  }>();
  const clip = comp.clips.find(c => c.id === id);
  if (!clip || comp.tracks.find(t => t.id === clip.trackId)?.locked) return null;

  async function suggest() {
    setBusy(true);
    setError("");
    setReview(undefined);
    try {
      const response = await fetch("/api/studio/timeline-edit-suggestion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction, state: timelineContext(comp, id) }),
      });
      const body = await response.json();
      if (!response.ok) {
        setError(typeof body.error === "string" ? body.error : "Motion suggestion unavailable.");
        return;
      }
      const next = mergeTimeline(comp, id, body);
      if ("error" in next) setError(next.error);
      else setReview({ original: comp, next, frames: timelinePatch.parse(body).frames });
    } catch {
      setError("Could not load motion. Try again or use manual keyframes.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="my-3 space-y-2 rounded-lg border border-white/15 p-3 text-xs">
      <label className="block font-semibold">Animate with Yandé
        <textarea className="mt-2 w-full rounded bg-black/40 p-2 font-normal" maxLength={300}
          placeholder="Zoom in slowly over two seconds" value={instruction} disabled={busy}
          onChange={e => { setInstruction(e.target.value); setReview(undefined); setError(""); }} />
      </label>
      <button type="button" disabled={busy || !instruction.trim()} onClick={suggest}
        className="rounded bg-orange-400 px-3 py-2 text-black disabled:opacity-50">
        {busy ? "Preparing…" : "Suggest keyframes"}
      </button>
      {error && <p role="alert">{error}</p>}
      {review && (review.original !== comp ? <p role="status">Timeline changed. Request a fresh suggestion.</p> :
        <>
          <ul className="space-y-1">
            {review.frames.map(f => <li key={f.property + f.timeMs}>
              {f.timeMs} ms · {f.property} {f.value} · {f.easing.replaceAll("_", " ")}
              {comp.keyframes.some(k => k.clipId === id && k.timeMs === f.timeMs && k.property === f.property) && " (replace)"}
            </li>)}
          </ul>
          <button type="button" className="p-2 text-orange-300" onClick={() => {
            apply(review.next);
            setReview(undefined);
          }}>Apply keyframes</button>
          <button type="button" className="p-2" onClick={() => setReview(undefined)}>Discard</button>
        </>)}
    </section>
  );
}
