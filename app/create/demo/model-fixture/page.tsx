import { notFound } from "next/navigation";
import { GltfStage } from "@/app/components/create/gltf-stage";
import "@/app/components/create/scene-studio.css";

/**
 * Dev-only fixture: the real glTF stage with a bundled textured GLB and two
 * hotspots, so Playwright can check loading, materials, hotspots and rotation.
 */
export default function ModelFixturePage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <main data-fixture="model" style={{ minHeight: "100vh", background: "#1d1a17", display: "grid", placeItems: "center" }}>
      <div style={{ position: "relative", width: "min(92vw, 560px)", aspectRatio: "1" }}>
        <GltfStage
          url="/demo/3d/textured-box.glb"
          progress={1}
          path="sweep"
          light={70}
          hotspots={[
            { label: "Seat fabric", x: 0, y: 0.2, z: 0.6, detail: "Hand-woven cotton from Thiès." },
            { label: "Arm rest", x: 0.45, y: -0.2, z: 0.45, href: "/create/demo/model-fixture#arm" },
          ]}
        />
      </div>
    </main>
  );
}
