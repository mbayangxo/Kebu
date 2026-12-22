"use client";
/* eslint-disable @next/next/no-img-element */
import { useMemo, useState, useSyncExternalStore } from "react";
import { CutoutStudio } from "@/app/components/create/cutout-studio";

/** Draws a plain pink backdrop with a dark subject, served as a same-origin data URL. */
function sample() {
  const c = document.createElement("canvas");
  c.width = 400; c.height = 300;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f6b4cd"; ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = "#281e5a"; ctx.beginPath(); ctx.ellipse(200, 170, 80, 110, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f6b4cd"; ctx.fillRect(190, 150, 20, 20); // backdrop-colored detail inside the subject
  return c.toDataURL("image/png");
}

export function CutoutFixtureClient() {
  // The sample is drawn with a canvas, so it only exists after hydration.
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const src = useMemo(() => (mounted ? sample() : ""), [mounted]);
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState<{ url: string; bytes: number } | null>(null);
  return (
    <main data-fixture="cutout" className="min-h-screen bg-neutral-100 p-6">
      <button type="button" onClick={() => setOpen(true)}>Open cutout studio</button>
      {saved ? (
        <figure data-saved-cutout data-bytes={saved.bytes} style={{ background: "#0a0", display: "inline-block" }}>
          <img src={saved.url} alt="Saved cutout" />
        </figure>
      ) : null}
      {open && src ? (
        <CutoutStudio
          src={src}
          upload={async (file) => {
            if (file.type !== "image/png") return { ok: false, error: "Expected a PNG." };
            setSaved({ url: URL.createObjectURL(file), bytes: file.size });
            return { ok: true, url: "blob:saved" };
          }}
          onSaved={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </main>
  );
}
