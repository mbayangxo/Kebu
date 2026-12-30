import "server-only";
import type { RemotionCompositionProgram } from "./remotion-program";

/**
 * The one real gate on ever actually RENDERING a `RemotionCompositionProgram` into a flattened
 * video file (as opposed to building/authoring one, which `remotion-program.ts` and
 * `remotion/KebuStudioComposition.tsx` already do for real, against the real `remotion` core
 * package). This is the exact "prepared, not executed" discipline already used for the OpenAI
 * provider adapter (`lib/yande/providers/openai.ts`, ledger D50) — DOCUMENTED and
 * type/contract-tested, never silently activated.
 *
 * `docs/KEBU_TECHNOLOGY_INTELLIGENCE_REGISTRY.md`'s Remotion entry (Tier 1 — Remotion's own
 * license/terms docs) found Kebu does not qualify for Remotion's no-charge tier
 * (individuals/orgs up to 3 people) and would need the "Automators" tier — a real $100/month
 * minimum plus $0.01/render — to actually run this in production for customers. Per this
 * round's explicit instruction not to introduce unnecessary spending, `KEBU_REMOTION_LICENSE_CONFIRMED`
 * defaults unset, and `remotionLicenseStatus()` reports NOT licensed until the owner has actually
 * purchased that license and explicitly set it — never flip this flag as a workaround or to make
 * a demo "work"; that is exactly the spending this round was told not to introduce.
 */
export type RemotionLicenseStatus = { licensed: true } | { licensed: false; reason: string };

export function remotionLicenseStatus(): RemotionLicenseStatus {
  const confirmed = (process.env.KEBU_REMOTION_LICENSE_CONFIRMED ?? "").trim().toLowerCase();
  if (confirmed === "true" || confirmed === "1") return { licensed: true };
  return {
    licensed: false,
    reason:
      "Remotion requires a paid company license for Kebu's commercial use (the free tier is individuals/orgs of up to 3 people; " +
      "the \"Automators\" tier — $100/month minimum plus $0.01 per render — is the one that actually fits an AI-invoked, " +
      "many-customer render feature; see docs/KEBU_TECHNOLOGY_INTELLIGENCE_REGISTRY.md's Remotion entry). Set " +
      "KEBU_REMOTION_LICENSE_CONFIRMED=true only once that license has genuinely been purchased and the owner has explicitly " +
      "authorized real Remotion render spend — never as a way to make this run anyway.",
  };
}

export type RemotionRenderResult = { ok: true; outputPath: string } | { ok: false; error: string };

/**
 * The exact subset of `@remotion/renderer`'s real public API this wrapper calls, matching that
 * package's own documented function signatures (`bundle`, `selectComposition`, `renderMedia`).
 * Declared locally, rather than imported from `@remotion/renderer`, because that package is
 * deliberately NOT installed in this project (its own install step downloads a real headless-
 * Chromium binary — a real disk/network cost this round's "no unnecessary spending" instruction
 * rules out introducing speculatively, before the license above is real). Once it genuinely is
 * installed, its own types should be used directly here instead of this local shim.
 */
export type RemotionRendererModule = {
  bundle(opts: { entryPoint: string }): Promise<string>;
  selectComposition(opts: { serveUrl: string; id: string; inputProps: unknown }): Promise<unknown>;
  renderMedia(opts: { composition: unknown; serveUrl: string; codec: string; outputLocation: string; inputProps: unknown }): Promise<unknown>;
};

const DEFAULT_LOADER = (): Promise<RemotionRendererModule> => {
  throw new Error(
    "@remotion/renderer is not installed in this project — see renderStudioCompositionWithRemotion's own file comment " +
      "(lib/studio/remotion-render.ts) for why, and pass a real loadRenderer once it genuinely is installed.",
  );
};

/**
 * Render a built `RemotionCompositionProgram` to a real video file via `@remotion/renderer` —
 * gated by `remotionLicenseStatus()`, which this function checks FIRST and refuses on, before
 * ever touching `loadRenderer` (never a silent no-op: callers get a specific, honest reason).
 *
 * `loadRenderer` is injected rather than a bare `await import("@remotion/renderer")` for two
 * real reasons, not only testability: (1) the package genuinely isn't installed yet (see the
 * type's own comment above), so a bare top-level import would break every build of this file
 * until it is; (2) it gives the real future caller, once the license is purchased and the
 * package installed, one place to supply the real module without this function's own logic
 * needing to change. The default loader throws the same honest "not installed" error either way.
 */
export async function renderStudioCompositionWithRemotion(
  program: RemotionCompositionProgram,
  opts: { entryPoint: string; outputPath: string; codec?: string },
  loadRenderer: () => Promise<RemotionRendererModule> = DEFAULT_LOADER,
): Promise<RemotionRenderResult> {
  const status = remotionLicenseStatus();
  if (!status.licensed) return { ok: false, error: status.reason };
  try {
    const renderer = await loadRenderer();
    const serveUrl = await renderer.bundle({ entryPoint: opts.entryPoint });
    const composition = await renderer.selectComposition({ serveUrl, id: program.compositionId, inputProps: program.props });
    await renderer.renderMedia({
      composition,
      serveUrl,
      codec: opts.codec ?? "h264",
      outputLocation: opts.outputPath,
      inputProps: program.props,
    });
    return { ok: true, outputPath: opts.outputPath };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Remotion render failed." };
  }
}
