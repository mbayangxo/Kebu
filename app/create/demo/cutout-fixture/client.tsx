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

/**
 * Same backdrop plus a second, fully disjoint subject in the corner — used
 * only by the multi-subject/batch-export test, behind `?variant=multi`, so
 * the original single-subject test's exact trimmed-size assertions (which
 * depend on there being only one shape in the photo) are never affected.
 */
function sampleMultiSubject() {
  const c = document.createElement("canvas");
  c.width = 400; c.height = 300;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f6b4cd"; ctx.fillRect(0, 0, 400, 300);
  ctx.fillStyle = "#281e5a"; ctx.beginPath(); ctx.ellipse(200, 170, 80, 110, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f6b4cd"; ctx.fillRect(190, 150, 20, 20);
  ctx.fillStyle = "#145a32"; ctx.fillRect(30, 20, 60, 50); // a second, disjoint subject, top-left
  return c.toDataURL("image/png");
}

export function CutoutFixtureClient() {
  // The sample is drawn with a canvas, so it only exists after hydration —
  // reading location.search the same way (not next/navigation's
  // useSearchParams, which would need a Suspense boundary this dev-only
  // fixture doesn't otherwise need).
  const mounted = useSyncExternalStore(() => () => {}, () => true, () => false);
  const multi = mounted && new URLSearchParams(window.location.search).get("variant") === "multi";
  const src = useMemo(() => (mounted ? (multi ? sampleMultiSubject() : sample()) : ""), [mounted, multi]);
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState<{ url: string; bytes: number }[]>([]);
  return (
    <main data-fixture="cutout" className="min-h-screen bg-neutral-100 p-6">
      <button type="button" onClick={() => setOpen(true)}>Open cutout studio</button>
      <div data-saved-count={saved.length}>
        {saved.map((s, i) => (
          <figure key={i} data-saved-cutout data-bytes={s.bytes} style={{ background: "#0a0", display: "inline-block" }}>
            <img src={s.url} alt={`Saved cutout ${i + 1}`} />
          </figure>
        ))}
      </div>
      {open && src ? (
        <CutoutStudio
          src={src}
          upload={async (file) => {
            if (file.type !== "image/png") return { ok: false, error: "Expected a PNG." };
            const url = URL.createObjectURL(file);
            setSaved((prev) => [...prev, { url, bytes: file.size }]);
            return { ok: true, url };
          }}
          onSaved={() => setOpen(false)}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </main>
  );
}
