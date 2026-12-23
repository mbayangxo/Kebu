"use client";

import { useState } from "react";
import { SpaceSection } from "@/app/components/create/space-section";
import { ImmersiveSpaceInspector } from "@/app/components/create/immersive-space-inspector";
import { SPACE_PRESETS, type ImmersiveSpace } from "@/lib/create/immersive-space";

export function SpaceFixture({ preset: q }: { preset?: string }) {
  const preset = q && q in SPACE_PRESETS ? (q as keyof typeof SPACE_PRESETS) : "aircraft";
  const [space, setSpace] = useState<ImmersiveSpace>(() => SPACE_PRESETS[preset]());
  return (
    <main data-fixture="space" className="grid gap-6 p-4 lg:grid-cols-[1fr_340px]">
      <div><SpaceSection value={space} heading={preset === "aircraft" ? "KD001 · 3D cabin" : space.name} editor={{ onPatch: ({ space: next }) => setSpace(next) }} /></div>
      <aside className="max-h-[90vh] overflow-auto rounded-xl border p-3" aria-label="Space inspector">
        <ImmersiveSpaceInspector value={space} onChange={setSpace} />
        <pre data-testid="space-json" hidden>{JSON.stringify(space)}</pre>
      </aside>
    </main>
  );
}
