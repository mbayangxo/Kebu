"use client";
import { MarketplaceReadyPanel } from "@/app/components/create/marketplace-ready-panel";
import { useState } from "react";
import { TrackEditor } from "@/app/components/create/track-editor";
import { ModelUploadButton } from "@/app/components/create/asset-url-picker";
import type { Track } from "@/lib/create/scene-tracks";
import "@/app/components/create/scene-studio.css";

export function TrackFixtureClient() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [modelUrl, setModelUrl] = useState("");
  return (
    <main data-fixture="track" style={{ maxWidth: 520, margin: "0 auto", padding: 16 }}>
      <TrackEditor projectId="fixture-project" src="/templates/maylecor/city-skyline.png" tracks={tracks} save={setTracks} />
      <pre data-tracks>{JSON.stringify(tracks)}</pre>
      <ModelUploadButton projectId="fixture-project" onUploaded={setModelUrl} />
      <MarketplaceReadyPanel projectId="fixture-project" />
      <output data-model-url>{modelUrl}</output>
    </main>
  );
}
