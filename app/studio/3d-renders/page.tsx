"use client";

import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { StudioWorldNav } from "@/app/components/studio/studio-world-nav";
import { KEBU } from "@/lib/kebu-brand";
import {
  parseImmersiveSpace,
  SPACE_PRESETS,
  type ImmersiveSpace,
} from "@/lib/create/immersive-space";
import type { SpaceStageHandle } from "@/app/components/create/immersive-space-stage";
import { SpaceRenderPanel } from "@/app/components/create/space-render-panel";

// Loaded only once a space is actually open — this page's first paint never
// pays for three.js, same lazy-load discipline the Builder block already
// uses for the identical component.
const ImmersiveSpaceStage = dynamic(
  () => import("@/app/components/create/immersive-space-stage").then((m) => m.ImmersiveSpaceStage),
  { ssr: false, loading: () => <div data-ready="false" style={{ aspectRatio: "16/9", background: "#111" }} /> },
);

const PRESET_LABEL: Record<keyof typeof SPACE_PRESETS, string> = {
  aircraft: "Private aircraft cabin",
  restaurant: "Restaurant dining room",
  screening: "Screening room with vintage TV",
  gallery: "Media gallery",
  courtyard: "Open courtyard",
  building: "Small building with a front courtyard",
};

const fieldStyle = { borderColor: KEBU.borders.default };

/**
 * A real UI entry point for rendering a still image from a KEBU 3D space —
 * the same render pipeline (`ImmersiveSpaceStage.renderStill` +
 * `SpaceRenderPanel`) the Builder gallery block already uses, not a second,
 * duplicated one. Closes the one named gap left on that engine: stills
 * previously only came from a dev script (`scripts/render-space-stills.mjs`,
 * a headless-Chromium batch tool with no UI at all), which an ordinary
 * Studio user could never reach. This page opens either a space exported
 * from Builder ("Download space (JSON)" there) or one of Kebu's own
 * built-in presets, and saves a render through Studio's own existing
 * upload route — no new asset-library code, the exact same path
 * `/studio/stickers` already uses to get a hosted URL.
 */
export default function Studio3DRendersPage() {
  const [space, setSpace] = useState<ImmersiveSpace | null>(null);
  const [spaceName, setSpaceName] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const api = useRef<SpaceStageHandle>(null);

  const openPreset = (id: keyof typeof SPACE_PRESETS) => {
    setError(null);
    setSpace(SPACE_PRESETS[id]());
    setSpaceName(PRESET_LABEL[id]);
  };

  const openFile = async (file: File) => {
    setError(null);
    if (file.size > 2_000_000) {
      setError("That file is too large to be a KEBU space (.kebu-space.json or exported space JSON).");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      setError("That file isn't valid JSON.");
      return;
    }
    const result = parseImmersiveSpace(parsed);
    if (!result.ok) {
      setError(`That file isn't a KEBU 3D space: ${result.error}`);
      return;
    }
    setSpace(result.space);
    setSpaceName(result.space.name || file.name.replace(/\.json$/i, ""));
  };

  const uploadRender = async ({ blob, label }: { blob: Blob; label: string }): Promise<string> => {
    const ext = blob.type === "image/png" ? "png" : blob.type === "image/jpeg" ? "jpg" : "webp";
    const form = new FormData();
    form.append("file", new File([blob], `${(spaceName + "-" + label).toLowerCase().replace(/[^a-z0-9]+/g, "-")}.${ext}`, { type: blob.type }));
    const res = await fetch("/api/studio/upload", { method: "POST", credentials: "include", body: form });
    const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (!res.ok || !data.url) throw new Error(data.error ?? "Could not save the render.");
    return data.url;
  };

  return (
    <div className="min-h-screen bg-[#FFFCF8] text-black">
      <StudioWorldNav />
      <main className="mx-auto max-w-[1040px] px-4 py-7 sm:px-7 lg:px-10">
        <header className="mb-7 border-b pb-6" style={fieldStyle}>
          <p className="text-[10px] font-black uppercase tracking-[.18em]" style={{ color: KEBU.orange }}>3D Space Renders</p>
          <h1 className="mt-2 text-4xl font-black tracking-[-.04em] sm:text-5xl">Render a still from a 3D space.</h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed" style={{ color: KEBU.muted }}>
            Open a 3D space you exported from Builder (gallery layout &ldquo;3D space&rdquo; → &ldquo;Download space (JSON)&rdquo;), or try one of Kebu&apos;s own built-in rooms, then render any view at any size and save it here in Studio.
          </p>
        </header>

        {error ? <div role="alert" className="mb-5 rounded-[16px] border px-4 py-3 text-xs font-semibold" style={{ borderColor: KEBU.status.errorBorder, background: KEBU.status.errorBg, color: KEBU.status.errorText }}>{error}</div> : null}

        {!space ? (
          <section className="space-y-4 rounded-[20px] border p-6" style={fieldStyle}>
            <div>
              <p className="mb-2 text-[11px] font-black uppercase tracking-wide">Open a space file</p>
              <button type="button" onClick={() => fileInput.current?.click()} className="min-h-11 rounded-full px-5 text-[10px] font-black uppercase tracking-[.12em] text-white" style={{ background: "#0F0D33" }}>
                Choose a .kebu-space.json file
              </button>
              <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label="Open space file" onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void openFile(file);
              }} />
            </div>
            <div>
              <p className="mb-2 text-[11px] font-black uppercase tracking-wide">Or try a built-in room</p>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(SPACE_PRESETS) as (keyof typeof SPACE_PRESETS)[]).map((id) => (
                  <button key={id} type="button" onClick={() => openPreset(id)} className="rounded-full border px-3 py-1.5 text-[10px] font-bold" style={fieldStyle}>
                    {PRESET_LABEL[id]}
                  </button>
                ))}
              </div>
            </div>
          </section>
        ) : (
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold">{spaceName}</p>
              <button type="button" onClick={() => { setSpace(null); setSpaceName(""); setError(null); }} className="text-[10px] font-black uppercase tracking-[.12em] underline">
                Open a different space
              </button>
            </div>
            <div data-testid="space-stage-host" style={{ position: "relative", aspectRatio: "16/9", overflow: "hidden", borderRadius: 20, border: `1px solid ${KEBU.borders.default}` }}>
              <ImmersiveSpaceStage
                ref={api}
                space={space}
                stop={0}
                look={{ x: 0, y: 0 }}
                reducedMotion={false}
                label={`${spaceName} in 3D`}
                onFail={(reason) => setError(`This space couldn't be shown: ${reason}`)}
              />
            </div>
            <SpaceRenderPanel api={api} space={space} currentStop={0} onUpload={uploadRender} uploadLabel="Save to my Studio uploads" />
          </section>
        )}
      </main>
    </div>
  );
}
