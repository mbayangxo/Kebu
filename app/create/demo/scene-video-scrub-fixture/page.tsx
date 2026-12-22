import { notFound } from "next/navigation";
import { SceneStudio } from "@/app/components/create/scene-studio";

/**
 * Dev-only fixture: a scroll-scrubbed video shot (checklist item "Video-to-scroll
 * … needs a browser check"). The clip is 3 one-second solid-colour segments
 * (red, lime, blue) generated with ffmpeg (public/demo/scene-studio/scrub-test.mp4)
 * so a real `e2e-*.spec.ts` can sample the rendered pixel colour at different
 * scroll fractions and confirm the browser's own `<video>` element actually seeks
 * to match scroll position — not just that `videoTime()` computes the right
 * number in isolation (already unit-tested in motion-core.test.ts).
 */
export default function SceneVideoScrubFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main data-fixture="scene-video-scrub">
      <div style={{ height: "60vh", display: "grid", placeItems: "center" }}>Scroll ↓</div>
      <SceneStudio
        mode="timeline"
        heading="Video scrub fixture"
        siteBase="/create/demo/scene-video-scrub-fixture"
        items={[{
          src: "/demo/studio/red-160x90.png",
          alt: "Scroll-scrubbed clip",
          videoSrc: "/demo/scene-studio/scrub-test.mp4",
          clipIn: 0,
          clipOut: 100,
        }]}
      />
      <div style={{ height: "80vh" }} />
    </main>
  );
}
