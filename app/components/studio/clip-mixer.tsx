"use client";

import { useEffect, useRef, useState } from "react";
import { effectiveClipVolume } from "@/lib/studio/audio-engine";
import { clipTransformAtTime, upsertKeyframe } from "@/lib/studio/keyframes";
import type { CompositionClip, StudioComposition } from "@/lib/studio/composition";

type Playback = {
  comp: StudioComposition;
  playheadMs: number;
  playing: boolean;
  urls: Record<string, string>;
};

function AudioClip({ clip, comp, playheadMs, playing, urls }: Playback & { clip: CompositionClip }) {
  const ref = useRef<HTMLAudioElement>(null);
  const src = urls[clip.sourceUrl!] ?? clip.sourceUrl!;
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    const local = playheadMs - clip.startMs;
    const volume = clipTransformAtTime(comp, clip, playheadMs).volume;
    audio.volume = Math.min(1, effectiveClipVolume(comp, clip.id, volume));
    audio.playbackRate = Math.max(0.1, Math.min(8, clip.speed));
    const seconds = (local * clip.speed + clip.sourceInMs) / 1000;
    if (Math.abs(audio.currentTime - seconds) > 0.16) audio.currentTime = seconds;
    if (playing && audio.paused) void audio.play().catch(() => undefined);
    if (!playing) audio.pause();
  }, [clip, comp, playheadMs, playing, src]);
  useEffect(() => {
    const audio = ref.current;
    return () => audio?.pause();
  }, []);
  return <audio hidden ref={ref} src={src} preload="auto" data-audio-clip={clip.id} />;
}

export function TimelineAudio(props: Playback) {
  const { comp, playheadMs } = props;
  const main = comp.tracks.find(t => t.kind === "video" && t.order === 0) ?? comp.tracks.find(t => t.kind === "video");
  const active = comp.clips.filter(c => c.sourceUrl && c.startMs <= playheadMs && playheadMs < c.startMs + c.durationMs);
  const primary = active.find(c => c.trackId === main?.id && comp.assets.find(a => a.url === c.sourceUrl)?.kind === "video");
  return <>{active.map(clip => {
    const track = comp.tracks.find(t => t.id === clip.trackId);
    if (!track || track.muted || clip === primary || (!track.solo && comp.tracks.some(t => t.solo))) return null;
    if (track.kind !== "audio" && track.kind !== "music" &&
        !(track.kind === "video" && comp.assets.find(a => a.url === clip.sourceUrl)?.kind === "video")) return null;
    return <AudioClip key={clip.id} clip={clip} {...props} />;
  })}</>;
}

export function ClipMixer({ comp, clip, playheadMs, apply, seek }: {
  comp: StudioComposition;
  clip: CompositionClip;
  playheadMs: number;
  apply: (next: StudioComposition) => void;
  seek: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<{ time: number; value: number }>();
  const track = comp.tracks.find(t => t.id === clip.trackId);
  if (!track || !["music","audio","video"].includes(track.kind) || !clip.sourceUrl ||
      comp.assets.find(a => a.url === clip.sourceUrl)?.kind === "image") return null;
  const time = Math.round(playheadMs - clip.startMs);
  const frames = comp.keyframes.filter(k => k.clipId === clip.id && k.property === "volume").sort((a,b) => a.timeMs - b.timeMs);
  const current = frames.find(k => k.timeMs === time);
  const value = draft?.time === time ? draft.value : current?.value ?? clip.volume;
  const full = !current && comp.keyframes.length >= 2000;
  const outside = time < 0 || time > clip.durationMs;
  function save() {
    if (outside || full || track?.locked) return;
    const next = upsertKeyframe(comp, { clipId: clip.id, property: "volume", value, timeMs: time, easing: current?.easing });
    if (!("error" in next)) { apply(next); setDraft(undefined); }
  }
  return <section className="space-y-2 rounded-xl border border-white/15 p-3 text-xs" aria-label="Volume automation">
    <h3 className="font-bold">Volume automation</h3>
    <p className="text-white/70">Keyframes override the clip level. Fades and track controls still apply. Preview tops out at 100%.</p>
    <fieldset disabled={outside || track.locked} className="space-y-2">
      <label className="block">Level at playhead · {Math.round(value * 100)}%
        <input aria-label="Volume keyframe level" className="w-full accent-orange-400" type="range" min={0} max={2}
          step={0.01} value={value} onChange={e => setDraft({time,value:e.currentTarget.valueAsNumber})} />
      </label>
      <button type="button" className="rounded bg-white/10 p-2 disabled:opacity-50"
        disabled={full} onClick={save}>{current ? "Update" : "Add"} volume keyframe</button>
    </fieldset>
    {outside && <p>Move the playhead inside this clip.</p>}
    {full && <p>Keyframe limit reached.</p>}
    <ul className="max-h-40 overflow-auto">{frames.map(k =>
      <li key={k.id} className="flex justify-between">
        <button type="button" onClick={() => seek(clip.startMs + k.timeMs)}>{(k.timeMs / 1000).toFixed(3)}s · {Math.round(k.value * 100)}%</button>
        <button type="button" className="p-2 text-orange-300" aria-label={"Remove volume keyframe at " + k.timeMs + " ms"}
          disabled={track.locked} onClick={() => {
            setDraft(undefined);
            apply({...comp, keyframes:comp.keyframes.filter(f => f.id !== k.id)});
          }}>Remove</button>
      </li>)}</ul>
  </section>;
}
