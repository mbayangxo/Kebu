"use client";

/**
 * Real-browser QA fixture for item 5 of the Stage A open list (docs/KEBU_DEFERRED_ITEMS_LEDGER.md
 * D72/D74/D80/D81) — the Behance reference's "torn-quote scene with two video halves and text in
 * the gap" technique, reproduced as a reusable pattern on the real
 * LegallyBlondeHeroLayout/LegallyBlondeEditCanvas system, not a parallel renderer.
 *
 * Investigation first: no new engine primitive was needed. `sceneVideos`'s CollageVideo type
 * already supports `frameShape: "torn"` (collage-video.ts's collageVideoClip()), and
 * CollageVideoLayer (collage-video-layer.tsx) already applies that clip-path straight to the
 * video frame. The "two halves + text in the gap" composition is just two CollageVideo entries
 * placed side by side with a text extraCutout positioned in the gap between them — an authoring
 * pattern, not a missing feature.
 *
 * Uses two real May Lècor video assets (not stock footage, and never the banned reference film
 * footage — see docs/REFERENCE-ART-REMOVAL.md): yaw-lyric.mp4 (the real lyric video for "Yaw Laa
 * Taan") and yaw-laa-taan-demo.mp4 (the real single's own demo/preview cut — see
 * public/may-design-draft/artist/provenance.json for this content's provenance). The gap text is
 * the real, confirmed song title "YAW LAA TAAN" rather than an invented quotation in May's voice
 * — the project's working practice is never to fabricate words and attribute them to a real
 * person.
 */
import { LegallyBlondeHeroLayout } from "@/app/components/create/legally-blonde-layout";
import { defaultCutoutCollageProps } from "@/lib/create/legally-blonde-defaults";
import type { CollageVideo } from "@/lib/create/collage-video";
import type { ExtraCutout } from "@/app/components/create/legally-blonde-layout";

const sceneVideos: CollageVideo[] = [
  {
    id: "torn-quote-left", label: "Yaw Laa Taan — lyric video",
    src: "/templates/maylecor/yaw-lyric.mp4", poster: "", captionsSrc: "", captionsLanguage: "en",
    mode: "loop", href: "", linkLabel: "Explore this story",
    leftPct: 3, topPct: 14, widthPct: 42, aspectRatio: 512 / 910,
    radius: 0, zIndex: 20, frameShape: "torn", frameWidth: 0, frameColor: "#ffffff",
    travelX: 0, travelY: 0, rotate: -2, endScale: 1, scrollStart: 0, scrollEnd: 1,
  },
  {
    id: "torn-quote-right", label: "Yaw Laa Taan — single demo",
    src: "/templates/maylecor/yaw-laa-taan-demo.mp4", poster: "", captionsSrc: "", captionsLanguage: "en",
    mode: "loop", href: "", linkLabel: "Explore this story",
    leftPct: 55, topPct: 14, widthPct: 42, aspectRatio: 512 / 910,
    radius: 0, zIndex: 20, frameShape: "torn", frameWidth: 0, frameColor: "#ffffff",
    travelX: 0, travelY: 0, rotate: 2, endScale: 1, scrollStart: 0, scrollEnd: 1,
  },
];

const extraCutouts: ExtraCutout[] = [
  {
    id: "torn-quote-gap-text",
    kind: "text",
    src: "",
    text: "YAW LAA TAAN",
    fontFamily: "editorial",
    fontSize: 34,
    textColor: "#2a0b1a",
    textAlign: "center",
    topPct: 40,
    leftPct: 42,
    widthPct: 16,
    zIndex: 31,
  },
];

export function MaylecorTornQuoteVideoFixture() {
  return (
    <section aria-label="May Lècor torn-quote two-video fixture" data-testid="maylecor-torn-quote-video-fixture" style={{ position: "relative", minHeight: 620 }}>
      <LegallyBlondeHeroLayout
        props={{
          ...defaultCutoutCollageProps(),
          title: "May Lècor",
          subtitle: "",
          titleAsText: true,
          backgroundHidden: true,
          extraCutouts,
          sceneVideos,
        }}
        fillCanvas={false}
      />
    </section>
  );
}
