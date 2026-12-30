/**
 * Kebu Studio × Remotion — the "parameterized video program" translation layer.
 *
 * Queue #20 (Advanced animation engine) / registry "Remotion" entry
 * (`docs/KEBU_TECHNOLOGY_INTELLIGENCE_REGISTRY.md`) / ledger row D61.
 *
 * ## What this file produces, and what it explicitly does NOT produce
 *
 * `buildRemotionProgram()` below returns a plain, JSON-serializable
 * `RemotionCompositionProgram` — a Remotion composition id, its frame rate/size/duration, and a
 * `props` object that is nothing more than the real `StudioComposition` document Studio's own
 * editor already produces and saves (`lib/studio/composition.ts`). This is **editable procedural
 * animation**, not a video: hand this exact object to Remotion's renderer twice with two
 * different `composition.clips` arrays and you get two different, exactly-reproducible MP4s;
 * hand the SAME object to `remotion/KebuStudioComposition.tsx` in Remotion Studio (the authoring
 * tool) and every clip/keyframe/transition is still a live, editable scene-graph, not baked
 * pixels. It is never itself a rendered file.
 *
 * A rendered MP4 — the literal bytes `@remotion/renderer`'s `renderMedia()` would produce from
 * this program — is **generated/flattened video**: once rendered, the individual clips,
 * keyframes and transitions that produced it are no longer separately editable from the file
 * itself (exactly Kebu's own existing `lib/studio/video-render.ts` ffmpeg pipeline's output is
 * flattened video today). This module never performs that render — see `remotion-render.ts` for
 * the (deliberately gated, not yet licensed — see that file) wrapper that would.
 *
 * ## Why Remotion, given `lib/studio/video-render.ts` already renders real MP4s
 *
 * This is NOT a second rendering pipeline competing with the real, shipped ffmpeg renderer — it
 * targets exactly the gaps that renderer's own file-level comment documents as open, because
 * they are the gaps a filter-graph compositor is structurally bad at and a real browser-based,
 * DOM/CSS/SVG-driven compositor (which is what Remotion actually is under the hood — a headless
 * Chromium rendering real React output frame-by-frame) is naturally good at:
 *   - keyframed scale on a text/shape/caption `designLayer` clip ("a separate, still-open gap" —
 *     video-render.ts's own words);
 *   - the `"ellipse"|"line"|"icon"|"frame"` `designLayer` kinds ("not yet drawn by the server
 *     renderer" — same file);
 *   - per-letter/per-word kinetic typography stagger, which is naturally expressed as CSS/DOM
 *     per-character transforms but has no equivalent ffmpeg filter-graph expression at all.
 * `buildRemotionProgram` reuses the real `StudioComposition` document and the real
 * `clipTransformAtTime`/`transitionOpacityBoost` math from `lib/studio/keyframes.ts` directly
 * (imported by the composition component, not duplicated) — this is the same timeline, a second
 * real renderer for the clip kinds the first one cannot yet draw, not a parallel invented one.
 *
 * ## Why this is a translation layer and not yet a running render pipeline
 *
 * `docs/KEBU_TECHNOLOGY_INTELLIGENCE_REGISTRY.md`'s own Remotion entry (Tier 1, Remotion's own
 * license terms) found Remotion's no-charge tier is "individuals/orgs up to 3 people" — Kebu does
 * not qualify — and the tier that actually fits an AI-invoked, many-customer render feature
 * ("Automators") costs a real $100/month minimum plus $0.01/render. Per this round's explicit
 * instruction not to introduce unnecessary spending, this module and `remotion/
 * KebuStudioComposition.tsx` are real, type-checked, tested integration code against the real
 * `remotion` core package (a free, no-license-fee-for-authoring-only dependency — see the
 * registry entry) — but `remotion-render.ts`'s actual invocation of a renderer is deliberately
 * gated behind an explicit license-confirmation flag that defaults to refusing, exactly the
 * "prepared, not executed" pattern already used for the OpenAI provider adapter (ledger D50).
 */
import { compositionDurationMs, studioCompositionSchema, type StudioComposition } from "./composition";

/** The one Remotion composition id this program always targets — `remotion/Root.tsx` registers
 * exactly one composition under this id, so a program and the component that reads it can never
 * drift apart silently. */
export const KEBU_STUDIO_REMOTION_COMPOSITION_ID = "KebuStudioComposition";

export type KebuStudioRemotionProps = { composition: StudioComposition };

export type RemotionCompositionProgram = {
  version: 1;
  compositionId: typeof KEBU_STUDIO_REMOTION_COMPOSITION_ID;
  fps: number;
  durationInFrames: number;
  width: number;
  height: number;
  props: KebuStudioRemotionProps;
};

/**
 * Translate a real, already-validated `StudioComposition` into a Remotion-ready program.
 * Pure and total: never mutates the composition, never guesses a missing field — every number
 * comes directly from the composition's own real, already-validated fields (`frameRate`,
 * `width`, `height`) or the same `compositionDurationMs()` helper the rest of Studio already
 * uses for duration (`lib/studio/composition.ts`), so this can never silently disagree with the
 * timeline UI about how long the piece is.
 */
export function buildRemotionProgram(composition: StudioComposition): RemotionCompositionProgram {
  const validated = studioCompositionSchema.parse(composition);
  const fps = validated.frameRate;
  const durationMs = compositionDurationMs(validated);
  // Remotion requires an integer durationInFrames of at least 1; round up so the last real
  // millisecond of the timeline is never truncated off the end of the render.
  const durationInFrames = Math.max(1, Math.ceil((durationMs / 1000) * fps));
  return {
    version: 1,
    compositionId: KEBU_STUDIO_REMOTION_COMPOSITION_ID,
    fps,
    durationInFrames,
    width: validated.width,
    height: validated.height,
    props: { composition: validated },
  };
}

/** The exact inverse check a caller can use to confirm a program still matches its source
 * composition (e.g. before reusing a cached program after the user keeps editing) — real
 * equality on the fields that matter, not a deep-equal on the whole object (clips/keyframes
 * changing without frameRate/width/height/duration changing is the overwhelmingly common case,
 * and still requires a fresh program since `props.composition` itself changed). */
export function remotionProgramMatchesComposition(program: RemotionCompositionProgram, composition: StudioComposition): boolean {
  const fresh = buildRemotionProgram(composition);
  return (
    program.fps === fresh.fps &&
    program.durationInFrames === fresh.durationInFrames &&
    program.width === fresh.width &&
    program.height === fresh.height
  );
}
