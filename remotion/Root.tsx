/**
 * Remotion's own entry point (consumed by `@remotion/renderer`'s `bundle()`/`selectComposition()`
 * and by the Remotion Studio authoring tool — never by Next.js' own route tree; this directory is
 * not part of the `app/` router and is its own, separate bundle root, the standard shape for a
 * Remotion project living inside a larger app).
 *
 * Registers exactly one real composition, `KEBU_STUDIO_REMOTION_COMPOSITION_ID`
 * ("KebuStudioComposition") — the same id `lib/studio/remotion-program.ts`'s `buildRemotionProgram`
 * always targets, so a program this codebase builds and the composition Remotion actually renders
 * can never silently drift apart. `calculateMetadata` derives the real frame count/size from the
 * composition prop itself via `buildRemotionProgram` (not a hardcoded default), so `durationInFrames`
 * is always the real timeline's own duration, including when a caller renders with a different
 * composition than the one in `defaultProps`.
 */
import { Composition, registerRoot } from "remotion";
import { studioCompositionSchema } from "@/lib/studio/composition";
import { buildRemotionProgram, KEBU_STUDIO_REMOTION_COMPOSITION_ID, type KebuStudioRemotionProps } from "@/lib/studio/remotion-program";
import { KebuStudioComposition } from "./KebuStudioComposition";

const EMPTY_PROPS: KebuStudioRemotionProps = {
  composition: studioCompositionSchema.parse({ version: 1, width: 1080, height: 1920, clips: [], tracks: [] }),
};

function RemotionRoot() {
  return (
    <Composition
      id={KEBU_STUDIO_REMOTION_COMPOSITION_ID}
      component={KebuStudioComposition}
      durationInFrames={30}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={EMPTY_PROPS}
      calculateMetadata={async ({ props }) => {
        const program = buildRemotionProgram(props.composition);
        return { durationInFrames: program.durationInFrames, fps: program.fps, width: program.width, height: program.height };
      }}
    />
  );
}

registerRoot(RemotionRoot);
