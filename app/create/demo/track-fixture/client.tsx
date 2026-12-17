"use client";
import { useState } from "react";
import { TrackEditor } from "@/app/components/create/track-editor";
import type { Track } from "@/lib/create/scene-tracks";
import "@/app/components/create/scene-studio.css";

export function TrackFixtureClient() {
  const [tracks, setTracks] = useState<Track[]>([]);
  return (
    <main data-fixture="track" style={{ maxWidth: 520, margin: "0 auto", padding: 16 }}>
      <TrackEditor projectId="fixture-project" src="/templates/maylecor/city-skyline.png" tracks={tracks} save={setTracks} />
      <pre data-tracks>{JSON.stringify(tracks)}</pre>
    </main>
  );
}
