"use client";

import { useEffect, useRef, useState } from "react";
import { ImmersiveSpaceStage, type SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { SPACE_PRESETS, TIMES_OF_DAY, type TimeOfDay } from "@/lib/create/immersive-space";

export function SpaceStillFixture() {
  const api = useRef<SpaceStageHandle>(null);
  const [params, setParams] = useState<{ preset: keyof typeof SPACE_PRESETS; stop: number; time: TimeOfDay } | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const preset = (q.get("preset") ?? "aircraft") as keyof typeof SPACE_PRESETS;
    const time = (TIMES_OF_DAY as readonly string[]).includes(q.get("time") ?? "") ? (q.get("time") as TimeOfDay) : "day";
    const t = window.setTimeout(() => setParams({ preset: preset in SPACE_PRESETS ? preset : "aircraft", stop: Number(q.get("stop") ?? 0) || 0, time }), 0);
    (window as unknown as { __kebuStill: () => unknown }).__kebuStill = () => api.current?.captureStill("image/webp", 0.8) ?? null;
    return () => window.clearTimeout(t);
  }, []);
  if (!params) return null;
  const space = { ...SPACE_PRESETS[params.preset](), time: params.time };
  (window as unknown as { __kebuStopCount: number }).__kebuStopCount = space.stops.length;
  return (
    <main data-fixture="space-still" style={{ position: "fixed", inset: 0, background: "#000" }}>
      <ImmersiveSpaceStage ref={api} space={space} stop={params.stop} look={{ x: 0, y: 0 }} reducedMotion label={space.name} />
    </main>
  );
}
