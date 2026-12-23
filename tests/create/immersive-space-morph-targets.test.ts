/**
 * Headless unit tests for `applyMorphTargets`'s lookup/clamping logic.
 * `mesh.morphTargetDictionary`/`morphTargetInfluences` are plain
 * object-graph state three.js keeps on a Mesh — no renderer needed to read
 * or write them — so this exercises the EXACT same code `buildSpace()`
 * calls, in plain Node, without a browser. What this does NOT prove: that
 * the resulting deformation actually renders correctly (morph-target
 * blending happens GPU-side at render time, which a headless test can't
 * observe) — that is browser/pixel-verified in
 * `tests/create/e2e-space-block.spec.ts`, the same split this track uses
 * for every other feature (mechanics here, real rendering there).
 */
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { applyMorphTargets } from "@/lib/create/immersive-space-three";

/** A mesh with one or more NAMED morph targets, set up the same way GLTFLoader does (an attribute's own `.name`, then `updateMorphTargets()` to build the dictionary from it) — not hand-constructed to match, so this proves the real loader-produced shape works. */
function namedMorphMesh(names: string[]) {
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.morphAttributes.position = names.map((name) => {
    const attr = new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position!.count * 3).fill(0.5), 3);
    attr.name = name;
    return attr;
  });
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
  mesh.updateMorphTargets();
  return mesh;
}

describe("applyMorphTargets", () => {
  it("undefined or empty weights is a genuine no-op, never throws", () => {
    const mesh = namedMorphMesh(["Squish"]);
    expect(() => applyMorphTargets(mesh, undefined)).not.toThrow();
    expect(mesh.morphTargetInfluences).toEqual([0]);
    applyMorphTargets(mesh, {});
    expect(mesh.morphTargetInfluences).toEqual([0]);
  });

  it("a matching named target's weight is applied to the right index", () => {
    const mesh = namedMorphMesh(["Squish", "Smile"]);
    applyMorphTargets(mesh, { Smile: 0.6 });
    expect(mesh.morphTargetInfluences).toEqual([0, 0.6]); // Squish untouched, Smile set
  });

  it("an unmatched name is silently skipped — no throw, and no accidental entry created", () => {
    const mesh = namedMorphMesh(["Squish"]);
    expect(() => applyMorphTargets(mesh, { Bounce: 1 })).not.toThrow();
    expect(mesh.morphTargetInfluences).toEqual([0]);
  });

  it("a weight outside 0–1 is clamped, not passed through raw (defensive, even though the schema already bounds it)", () => {
    const mesh = namedMorphMesh(["Squish"]);
    applyMorphTargets(mesh, { Squish: 5 });
    expect(mesh.morphTargetInfluences![0]).toBe(1);
    applyMorphTargets(mesh, { Squish: -5 });
    expect(mesh.morphTargetInfluences![0]).toBe(0);
  });

  it("each mesh under root only gets the weights for targets it actually has — two different meshes with two different target sets, set together in one call", () => {
    const root = new THREE.Group();
    const face = namedMorphMesh(["Smile", "Frown"]);
    const flag = namedMorphMesh(["Wave"]);
    root.add(face, flag);
    applyMorphTargets(root, { Smile: 0.8, Wave: 0.4, Nonexistent: 1 });
    expect(face.morphTargetInfluences).toEqual([0.8, 0]); // Frown untouched
    expect(flag.morphTargetInfluences).toEqual([0.4]);
  });

  it("a plain mesh with no morph targets at all under the same root is skipped without crashing", () => {
    const root = new THREE.Group();
    const plain = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
    const morphed = namedMorphMesh(["Squish"]);
    root.add(plain, morphed);
    expect(() => applyMorphTargets(root, { Squish: 0.5 })).not.toThrow();
    expect(morphed.morphTargetInfluences).toEqual([0.5]);
  });

  it("each mesh clone (plain or SkeletonUtils) keeps an independent morphTargetInfluences array, so setting weights on one placement never touches another sharing the same source mesh", () => {
    const original = namedMorphMesh(["Squish"]);
    const cloneA = original.clone();
    const cloneB = original.clone();
    applyMorphTargets(cloneA, { Squish: 0.9 });
    applyMorphTargets(cloneB, { Squish: 0.1 });
    expect(cloneA.morphTargetInfluences).toEqual([0.9]);
    expect(cloneB.morphTargetInfluences).toEqual([0.1]);
    expect(original.morphTargetInfluences).toEqual([0]);
  });
});
