"use client";

import { useState } from "react";
import { SpaceSection } from "@/app/components/create/space-section";
import { ImmersiveSpaceInspector } from "@/app/components/create/immersive-space-inspector";
import { SPACE_PRESETS } from "@/lib/create/immersive-space";
import type { ProductDraftScope } from "@/lib/studio/product-draft";

export function SpaceStudio({ scope }: { scope: ProductDraftScope }) {
  const [open, setOpen] = useState(false);
  const [space, setSpace] = useState(SPACE_PRESETS.restaurant);
  const [take, setTake] = useState(0);
  return (
    <section className="mx-auto max-w-[1240px] px-[5%] py-4 text-stone-950">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full justify-between rounded-2xl bg-stone-900 p-5 text-left font-semibold text-white">
        3D environment studio <span>{open ? "Close" : "Open ↗"}</span>
      </button>
      {open && <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <SpaceSection key={take} value={space} editor={{ onPatch: patch => setSpace(patch.space) }} />
          <button type="button" className="my-2 rounded-full border px-4 py-2" onClick={() => setTake(take + 1)}>Replay scene</button>
        </div>
        <aside className="rounded-xl border bg-white p-4 lg:max-h-[86vh] lg:overflow-y-auto" aria-label="Environment settings">
          <ImmersiveSpaceInspector value={space} onChange={setSpace} scope={scope}/>
        </aside>
      </div>}
    </section>
  );
}
