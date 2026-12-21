import { notFound } from "next/navigation";
import { SceneStudio } from "@/app/components/create/scene-studio";

/** Dev-only fixture: a scroll-driven Scene Studio timeline with one moving cutout and one link. */
export default function SceneFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  const frames = [
    { at: 0, x: 10, y: 50, rotation: -10, scale: 0.8, opacity: 100, ease: "linear" as const },
    { at: 100, x: 90, y: 30, rotation: 0, scale: 1, opacity: 100, ease: "linear" as const },
  ];
  return (
    <main data-fixture="scene">
      <div style={{ height: "60vh", display: "grid", placeItems: "center" }}>Scroll ↓</div>
      <SceneStudio
        mode="timeline"
        heading="Fixture scene"
        siteBase="/create/demo/scene-fixture"
        items={[{ src: "/templates/maylecor/city-skyline.png", alt: "City", tracks: [
          { kind: "image", label: "May", url: "/templates/maylecor/may-figure.png", frames },
          { kind: "link", label: "Music", url: "/music", frames },
        ] }]}
      />
      <div style={{ height: "80vh" }} />
      <SceneStudio mode="lineup" heading="Product lineup" siteBase="/create/demo/scene-fixture"
        items={["Citrus", "Berry", "Ginger", "Mint"].map((name) => ({
          src: "/templates/maylecor/city-skyline.png",
          alt: name,
          modelUrl: `https://models.example.test/${name.toLowerCase()}.glb`,
        }))}
      />
    </main>
  );
}
