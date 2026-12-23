import { notFound } from "next/navigation";
import { SceneStudio } from "@/app/components/create/scene-studio";

/**
 * Dev-only fixture: a scroll-driven Scene Studio shot with a masked layer
 * (circle reveal, stationary, so only the clip-path changes) and a curved-path
 * layer (its x/y follows an authored quadratic Bézier instead of a straight
 * line between two keyframes) — for the motion editor's masks + authored
 * motion paths slice.
 */
export default function SceneMaskPathFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  const maskFrames = [
    { at: 0, x: 50, y: 50, rotation: 0, scale: 1, opacity: 100, maskReveal: 0, ease: "linear" as const },
    { at: 100, x: 50, y: 50, rotation: 0, scale: 1, opacity: 100, maskReveal: 100, ease: "linear" as const },
  ];
  const curvedFrames = [
    { at: 0, x: 10, y: 50, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const, curve: { x: 80, y: 10 } },
    { at: 100, x: 90, y: 50, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const },
  ];
  const straightFrames = [
    { at: 0, x: 10, y: 80, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const },
    { at: 100, x: 90, y: 80, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const },
  ];
  return (
    <main data-fixture="scene-mask-path">
      <div style={{ height: "60vh", display: "grid", placeItems: "center" }}>Scroll ↓</div>
      <SceneStudio
        mode="timeline"
        heading="Mask + path fixture"
        siteBase="/create/demo/scene-mask-path-fixture"
        items={[{
          src: "/templates/maylecor/city-skyline.png",
          alt: "City",
          tracks: [
            { kind: "image", label: "Masked portrait", url: "/templates/maylecor/may-figure.png", mask: { shape: "circle" }, frames: maskFrames },
            { kind: "image", label: "Curved path", url: "/templates/maylecor/may-figure.png", frames: curvedFrames },
            { kind: "image", label: "Straight path", url: "/templates/maylecor/may-figure.png", frames: straightFrames },
          ],
        }]}
      />
      <div style={{ height: "80vh" }} />
    </main>
  );
}
