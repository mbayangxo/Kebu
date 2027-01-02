"use client";

import { useState } from "react";
import { CutoutStudio } from "@/app/components/create/cutout-studio";

/**
 * D79's real finding: Silhouette Outline only ever existed as a live SVG filter on the
 * May Lècor hero's own layers — a real customer following Cutout Studio's documented
 * path (D77) had no discoverable way to apply an outline to their own cutout, because
 * every other surface (freeform canvas, product photo, a generic image section) has no
 * SVG-filter rendering wired in to hook into. This fixture proves the generic, baked
 * alternative (lib/create/baked-outline.ts) is real and reachable from the actual
 * Cutout Studio component every customer uses — not a May Lècor-specific path, and not
 * a separate component built only for this fixture.
 *
 * The "upload" here never leaves the browser: it just decodes the resulting PNG back
 * into an <img> so a real test (or a human) can inspect the saved pixels directly,
 * the same discipline already used by other QA fixtures in this folder.
 */
export function GenericCutoutOutlineFixture({ initiallyOpen = false }: { initiallyOpen?: boolean }) {
  // Closed by default: Cutout Studio is a full-screen modal. Opening it on the
  // stacked appearance QA page covers every other fixture and stalls scroll.
  const [open, setOpen] = useState(initiallyOpen);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);

  return (
    <section aria-label="Generic Cutout Studio outline fixture" data-testid="generic-cutout-outline-fixture" className="relative p-4">
      <p className="mb-2 text-xs text-black/60">
        QA fixture only — proves the real, generic (non-May) Assets-panel outline capability (D79) using the actual
        Cutout Studio component, not a reimplementation.
      </p>
      {!open ? (
        <button type="button" className="rounded-full bg-black px-3 py-1.5 text-xs font-semibold text-white" onClick={() => setOpen(true)}>
          Reopen Cutout Studio
        </button>
      ) : null}
      {open ? (
        <CutoutStudio
          src="/templates/maylecor/decorative-cutout-pink-tulle.png"
          upload={async (file) => {
            const url = URL.createObjectURL(file);
            return { ok: true, url };
          }}
          onSaved={(url) => { setSavedUrl(url); setOpen(false); }}
          onClose={() => setOpen(false)}
        />
      ) : null}
      {savedUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img data-testid="generic-cutout-outline-result" src={savedUrl} alt="Saved cutout with outline" className="mt-3 max-h-80" />
      ) : null}
    </section>
  );
}
