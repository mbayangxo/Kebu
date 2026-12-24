"use client";

import { useId, useState } from "react";
import { defaultPageTransition, pageTransitionSchema, type KcdPage, type PageTransition } from "@/lib/creative-core";
import { BUILDER_PANEL as BUILDER } from "@/lib/create/builder-panel-appearance";

const style = { borderColor: BUILDER.border, background: BUILDER.surface, color: BUILDER.ink, colorScheme: BUILDER.colorScheme };
const field = "w-full rounded-lg border px-2.5 py-2 text-[12px]";

/**
 * How this page arrives/leaves when a visitor navigates to or from it — a real page-level
 * setting (`updatePage`'s `pageTransition`), not a second router or a second animation engine:
 * the browser's own cross-document View Transition, opted into with a `<meta>` tag the published
 * page already renders when a transition other than "none" is set (see page-transition-head.tsx).
 * Reusable: mount wherever a page is selected with a submit callback, same shape as
 * `KcdParallaxControls`/`KcdMotionControls` — this session mounts it in the QA page-settings
 * fixture; production page-settings panel integration is a separate wiring step (see this
 * session's report).
 */
export function KcdPageTransitionControls({ page, submit }: { page: KcdPage; submit: (label: string, pageTransition: PageTransition | null) => void }) {
  const parsed = pageTransitionSchema.safeParse(page.pageTransition);
  const transition = parsed.success ? parsed.data : undefined;
  const unsupported = page.pageTransition !== undefined && !transition;
  const id = useId();
  const [draftDuration, setDraftDuration] = useState(String(transition?.durationMs ?? defaultPageTransition.durationMs));
  const save = (next: PageTransition | null) => submit("Change page transition", next);
  const change = <K extends keyof PageTransition>(key: K, value: PageTransition[K]) => save({ ...(transition ?? defaultPageTransition), [key]: value });

  return <details className="border-t pt-3" style={{ borderColor: BUILDER.border }}>
    <summary className="cursor-pointer text-[12px] font-semibold">Page transition</summary>
    <div className="space-y-3 pt-3">
      {unsupported ? <p role="alert" className="text-[12px]">This saved page transition is unsupported. Its content is preserved.</p> : null}
      <label htmlFor={id} className="block space-y-1 text-[12px]">How this page arrives / leaves
        <select id={id} className={field} style={style} disabled={unsupported} value={transition?.kind ?? "none"} onChange={(e) => e.target.value === "none" ? save(null) : change("kind", e.target.value as PageTransition["kind"])}>
          <option value="none">None (instant)</option>
          <option value="fade">Fade</option>
          <option value="slide-left">Slide left</option>
          <option value="slide-right">Slide right</option>
          <option value="dissolve">Dissolve</option>
        </select>
      </label>
      {transition ? <label className="block space-y-1 text-[12px]">Duration (ms)
        <input type="number" min={100} max={2000} className={field} style={style} value={draftDuration}
          onChange={(e) => setDraftDuration(e.target.value)}
          onBlur={() => { const n = Number(draftDuration); if (Number.isFinite(n) && n !== transition.durationMs) change("durationMs", Math.max(100, Math.min(2000, Math.round(n)))); }} />
      </label> : null}
      <p className="text-[11px]" style={{ color: BUILDER.muted }}>Plays automatically on real navigation to or from this page — no custom code, and it degrades to an ordinary instant page change in any browser that does not yet support it.</p>
    </div>
  </details>;
}
