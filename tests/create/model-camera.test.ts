import { describe, expect, test } from "vitest";
import { cameraPose, hotspotsSchema, modelFormat, smoothstep } from "@/lib/create/model-camera";
import { sectionPropsSchemas } from "@/lib/create/website-schema";

describe("shared 3D camera choreography", () => {
  test("matches the original OBJ stage formulas at the start, middle and end", () => {
    for (const t of [0, 0.5, 1]) {
      const u = t * t * (3 - 2 * t);
      expect(cameraPose("orbit", "turn", t, 0.3)).toEqual({ yaw: 0.3 + u * 2.3 + u * Math.PI * 2, tilt: -0.18, zoom: 1, lift: 0 });
      expect(cameraPose("rise", "lift", t)).toEqual({ yaw: 0, tilt: u * 1.35 - 0.7, zoom: 1, lift: 0.25 * (u - 1) });
      expect(cameraPose("push", "still", t).zoom).toBeCloseTo(0.62 + 0.38 * u);
      expect(cameraPose("sweep", "still", t).yaw).toBeCloseTo(u - 0.5);
    }
  });
  test("clamps bad progress and spin instead of producing NaN cameras", () => {
    expect(cameraPose("orbit", "still", Number.NaN, Number.NaN)).toEqual(cameraPose("orbit", "still", 1, 0));
    expect(smoothstep(-4)).toBe(0);
    expect(smoothstep(9)).toBe(1);
  });
  test("routes GLB/glTF to the PBR stage and keeps OBJ on the original stage", () => {
    expect(modelFormat("https://cdn.example/cabin.GLB?v=2")).toBe("gltf");
    expect(modelFormat("https://cdn.example/scene.gltf#node")).toBe("gltf");
    expect(modelFormat("https://cdn.example/seat.obj")).toBe("obj");
    expect(modelFormat("https://cdn.example/glb/seat.obj")).toBe("obj");
  });
});

describe("hotspot persistence", () => {
  test("gallery items save hotspots and reject unsafe or excessive ones", () => {
    const base = { layout: "immersive", items: [{ src: "/cover.jpg", modelUrl: "https://cdn.example/cabin.glb" }] };
    const ok = sectionPropsSchemas.gallery.safeParse({ ...base, items: [{ ...base.items[0], hotspots: [{ label: "Seat", x: 0, y: 0.2, z: 0.6, href: "/boarding" }] }] });
    expect(ok.success).toBe(true);
    expect(sectionPropsSchemas.gallery.safeParse({ ...base, items: [{ ...base.items[0], hotspots: [{ label: "x", x: 0, y: 0, z: 0, href: "javascript:alert(1)" }] }] }).success).toBe(false);
    expect(hotspotsSchema.safeParse(Array.from({ length: 13 }, () => ({ label: "a", x: 0, y: 0, z: 0 }))).success).toBe(false);
    expect(hotspotsSchema.safeParse([{ label: "far", x: 9, y: 0, z: 0 }]).success).toBe(false);
  });
});
