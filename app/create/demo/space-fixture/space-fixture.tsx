"use client";

import { useState } from "react";
import { SpaceStudio } from "@/app/components/studio/space-studio";
import { SpaceSection } from "@/app/components/create/space-section";
import { ImmersiveSpaceInspector } from "@/app/components/create/immersive-space-inspector";
import { kdirectionAircraft, type ImmersiveSpace } from "@/lib/create/immersive-space";

import type { DataMode } from "@/lib/create/data-mode";

export function SpaceFixture({ dataMode }: { dataMode: DataMode }) {
  const [space, setSpace] = useState<ImmersiveSpace>(() => kdirectionAircraft());
  return (
    <><main data-fixture="space" className="grid gap-6 p-4 lg:grid-cols-[1fr_340px]">
      <div><SpaceSection value={space} dataMode={dataMode} heading="KD001 · 3D cabin" editor={{ onPatch: ({ space: next }) => setSpace(next) }} /></div>
      <aside className="max-h-[90vh] overflow-auto rounded-xl border p-3" aria-label="Space inspector">
        <ImmersiveSpaceInspector scope={{userId:"fixture",businessId:null}} value={space} onChange={setSpace} />
        <pre data-testid="space-json" hidden>{JSON.stringify(space)}</pre>
      </aside>
    </main><SpaceStudio scope={{userId:"fixture",businessId:null}} /></>
  );
}
