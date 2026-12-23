"use client";

/**
 * Real geometry/vertex editing on an imported model: select one of the
 * model's own vertex-position GROUPS (every vertex glTF export placed at
 * that exact original position, moving together — see
 * `vertexGroupKey()`'s own doc comment in lib/create/immersive-space.ts)
 * and move it by a real offset, with real undo. Deliberately not a
 * draggable on-canvas gizmo (picking a vertex still needs a click; moving
 * it is three numeric fields + Apply, not a drag handle) — a smaller,
 * honestly-scoped, fully keyboard/automatable control surface for the
 * same real edit, not a cosmetic stand-in for one.
 *
 * Self-contained, like the inspector's own "Download GLB" button and
 * "Read material & part names" loader: a one-off three.js operation run
 * inline here, with its own small canvas, because the inspector form has
 * no live 3D view of its own to share with (the main space preview is a
 * separate component elsewhere in the page tree).
 */
import { useEffect, useRef, useState } from "react";
import type * as Three from "three";
import { vertexGroupKey, type Vec3 } from "@/lib/create/immersive-space";

type VertexGroup = { key: string; mesh: Three.Mesh; localOriginal: Vec3 };
type Runtime = {
  groups: VertexGroup[];
  render: () => void;
  pick: (ndcX: number, ndcY: number) => string | null;
  setSelected: (key: string | null) => void;
  setEdits: (edits: Record<string, Vec3> | undefined) => void;
  dispose: () => void;
};

const MAX_GROUPS = 64;

/**
 * The nearest named part/node an Object3D belongs to (same convention
 * `immersive-space-three.ts`'s own `nearestPartName()` uses) — matters
 * because two different meshes can share identical LOCAL vertex
 * coordinates (two legs of one table, two placements of the same asset);
 * scoping a vertex-group key by its part keeps those edits independent.
 */
function nearestPartName(obj: Three.Object3D): string {
  let cur: Three.Object3D | null = obj;
  while (cur) {
    if (cur.name) return cur.name;
    cur = cur.parent;
  }
  return "";
}

async function createRuntime(canvas: HTMLCanvasElement, data: ArrayBuffer, url: string, initialEdits: Record<string, Vec3> | undefined): Promise<{ tooMany: true; count: number } | { tooMany: false; runtime: Runtime }> {
  const THREE = await import("three");
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.4));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(2, 3, 2);
  scene.add(key);

  const base = url.split(/[?#]/)[0].replace(/[^/]*$/, "");
  const gltf = await new GLTFLoader().parseAsync(data, base);
  const model = gltf.scene;

  // Apply any edits ALREADY saved on this object before anything else is
  // measured or framed, so re-opening the editor shows the model exactly
  // as it already is, not its un-edited original.
  const applyEdits = (edits: Record<string, Vec3> | undefined) => {
    model.traverse((n) => {
      const m = n as Three.Mesh;
      if (!m.isMesh) return;
      const position = m.geometry.getAttribute("position") as Three.BufferAttribute | undefined;
      if (!position) return;
      const partName = nearestPartName(m);
      const edited = new Float32Array(position.array.length);
      let changed = false;
      for (let i = 0; i < position.count; i++) {
        const x = position.getX(i);
        const y = position.getY(i);
        const z = position.getZ(i);
        const delta = edits?.[`${partName}::${vertexGroupKey(x, y, z)}`];
        edited[i * 3] = x + (delta?.[0] ?? 0);
        edited[i * 3 + 1] = y + (delta?.[1] ?? 0);
        edited[i * 3 + 2] = z + (delta?.[2] ?? 0);
        if (delta) changed = true;
      }
      if (changed || m.userData.vertexEditedOnce) {
        m.geometry.setAttribute("position", new THREE.Float32BufferAttribute(edited, 3));
        m.geometry.computeVertexNormals();
        m.geometry.computeBoundingBox();
        m.geometry.computeBoundingSphere();
        m.userData.vertexEditedOnce = true;
      }
    });
  };
  applyEdits(initialEdits);

  const box = new THREE.Box3().setFromObject(model);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const radius = Number.isFinite(sphere.radius) && sphere.radius > 0 ? sphere.radius : 1;
  const holder = new THREE.Group();
  holder.position.sub(sphere.center);
  holder.add(model);
  scene.add(holder);
  // Every mesh's matrixWorld must reflect holder's own position (set just
  // above) before any mesh-local → holder-local conversion below is valid.
  holder.updateMatrixWorld(true);
  camera.position.set(radius * 1.6, radius * 1.3, radius * 2.1);
  camera.lookAt(0, 0, 0);

  // Discover every unique vertex-position GROUP, scoped per mesh/part (see
  // nearestPartName()'s own doc comment) by the mesh's own ORIGINAL
  // (un-edited, already-applied-above) LOCAL position — the exact same key
  // the server engine (immersive-space-three.ts) groups by, so an edit
  // made here is found and applied there, and vice versa.
  const groupMap = new Map<string, VertexGroup>();
  model.traverse((n) => {
    const m = n as Three.Mesh;
    if (!m.isMesh) return;
    const position = m.geometry.getAttribute("position") as Three.BufferAttribute | undefined;
    if (!position) return;
    const partName = nearestPartName(m);
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const y = position.getY(i);
      const z = position.getZ(i);
      const k = `${partName}::${vertexGroupKey(x, y, z)}`;
      if (!groupMap.has(k)) groupMap.set(k, { key: k, mesh: m, localOriginal: [x, y, z] });
    }
  });
  if (groupMap.size > MAX_GROUPS) {
    renderer.dispose();
    return { tooMany: true, count: groupMap.size };
  }
  const groups = [...groupMap.values()];

  const markerGeo = new THREE.SphereGeometry(Math.max(0.01, radius * 0.035), 12, 10);
  const idleMat = new THREE.MeshBasicMaterial({ color: "#ffcc33", depthTest: false });
  const selectedMat = new THREE.MeshBasicMaterial({ color: "#ff3344", depthTest: false });
  const markers = new Map<string, Three.Mesh>();
  for (const g of groups) {
    const marker = new THREE.Mesh(markerGeo, idleMat.clone());
    marker.renderOrder = 10;
    marker.userData.groupKey = g.key;
    holder.add(marker);
    markers.set(g.key, marker);
  }
  // A marker's displayed position is the group's OWN mesh-local point
  // (original + any current delta, both in that mesh's own local space)
  // carried through that mesh's real transform chain — correct regardless
  // of whether its node has translation, rotation or scale, not just an
  // offset added directly in the shared holder frame.
  const point = new THREE.Vector3();
  const refreshMarkerPositions = (edits: Record<string, Vec3> | undefined) => {
    for (const g of groups) {
      const delta = edits?.[g.key];
      const marker = markers.get(g.key)!;
      point.set(g.localOriginal[0] + (delta?.[0] ?? 0), g.localOriginal[1] + (delta?.[1] ?? 0), g.localOriginal[2] + (delta?.[2] ?? 0));
      g.mesh.localToWorld(point);
      holder.worldToLocal(point);
      marker.position.copy(point);
    }
  };
  refreshMarkerPositions(initialEdits);

  const resize = () => {
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const render = () => {
    resize();
    renderer.render(scene, camera);
  };

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pick = (ndcX: number, ndcY: number): string | null => {
    ndc.set(ndcX, ndcY);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects([...markers.values()], false)[0];
    return hit ? ((hit.object.userData.groupKey as string) ?? null) : null;
  };
  const setSelected = (selectedKey: string | null) => {
    for (const [k, marker] of markers) marker.material = (k === selectedKey ? selectedMat : idleMat) as Three.MeshBasicMaterial;
  };

  return {
    tooMany: false,
    runtime: {
      groups,
      render,
      pick,
      setSelected,
      setEdits: (edits) => {
        applyEdits(edits);
        refreshMarkerPositions(edits);
        render();
      },
      dispose: () => {
        markerGeo.dispose();
        idleMat.dispose();
        selectedMat.dispose();
        model.traverse((n) => {
          const m = n as Three.Mesh;
          m.geometry?.dispose?.();
        });
        renderer.dispose();
      },
    },
  };
}

export function ModelVertexEditor({
  modelUrl,
  vertexEdits,
  onChange,
}: {
  modelUrl: string;
  vertexEdits: Record<string, Vec3> | undefined;
  onChange: (next: Record<string, Vec3> | undefined) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const vertexEditsRef = useRef(vertexEdits);
  useEffect(() => {
    vertexEditsRef.current = vertexEdits;
  }, [vertexEdits]);
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error" | "too-many">("idle");
  const [tooManyCount, setTooManyCount] = useState(0);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [move, setMove] = useState<Vec3>([0, 0, 0]);
  const [history, setHistory] = useState<{ key: string; previous: Vec3 | undefined }[]>([]);

  useEffect(() => () => runtime.current?.dispose(), []);
  // The canvas is CSS-hidden (display:none) until status is "ready" (see
  // the JSX below), so it has zero layout size right up until then — a
  // real bug found and fixed while building this: calling render() inside
  // load() itself, synchronously once createRuntime() resolves, still ran
  // against the still-hidden, zero-size canvas (React had not yet
  // committed the "ready" state to the DOM), sizing the WebGL drawing
  // buffer to 1×1 and showing one flat, stretched colour forever after.
  // Rendering only from an effect keyed on `status` guarantees the DOM
  // has already committed "ready" (canvas visible, real layout size) by
  // the time it runs.
  useEffect(() => {
    if (status === "ready") runtime.current?.render();
  }, [status]);

  const load = async () => {
    setStatus("loading");
    try {
      const { fetchModel } = await import("@/lib/create/model-camera");
      const data = await fetchModel(modelUrl, new AbortController().signal);
      if (!canvas.current) return;
      const result = await createRuntime(canvas.current, data, modelUrl, vertexEditsRef.current);
      if (result.tooMany) {
        setTooManyCount(result.count);
        setStatus("too-many");
        return;
      }
      runtime.current = result.runtime;
      setStatus("ready");
    } catch {
      setStatus("error");
    }
  };

  const selectGroup = (key: string | null) => {
    setSelectedKey(key);
    runtime.current?.setSelected(key);
    runtime.current?.render();
    const current = key ? (vertexEditsRef.current?.[key] ?? [0, 0, 0]) : [0, 0, 0];
    setMove(current as Vec3);
  };

  const applyMove = () => {
    if (!selectedKey) return;
    const previous = vertexEditsRef.current?.[selectedKey];
    const next = { ...(vertexEditsRef.current ?? {}) };
    const isZero = move[0] === 0 && move[1] === 0 && move[2] === 0;
    if (isZero) delete next[selectedKey];
    else next[selectedKey] = move;
    setHistory((h) => [...h, { key: selectedKey, previous }]);
    const nextEdits = Object.keys(next).length ? next : undefined;
    onChange(nextEdits);
    runtime.current?.setEdits(nextEdits);
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    const next = { ...(vertexEditsRef.current ?? {}) };
    if (last.previous) next[last.key] = last.previous;
    else delete next[last.key];
    setHistory((h) => h.slice(0, -1));
    const nextEdits = Object.keys(next).length ? next : undefined;
    onChange(nextEdits);
    runtime.current?.setEdits(nextEdits);
    if (selectedKey === last.key) setMove(last.previous ?? [0, 0, 0]);
  };

  const resetAll = () => {
    setHistory([]);
    onChange(undefined);
    runtime.current?.setEdits(undefined);
    setMove([0, 0, 0]);
  };

  return (
    <div className="space-y-1 rounded border p-1.5">
      <p className="opacity-70">Vertices · select a point of the model's own geometry and move it, with undo. Real geometry editing, not a material or visibility change.</p>
      {status === "idle" ? (
        <button type="button" className="rounded border px-2 py-1" onClick={() => void load()}>Load vertices</button>
      ) : (
        <>
          {status === "loading" ? <p role="status">Reading the model…</p> : null}
          {status === "error" ? <p role="alert">Could not read this model's vertices.</p> : null}
          {status === "too-many" ? <p role="status">This model has {tooManyCount} vertex points — too many to edit individually here. Pick a simpler model.</p> : null}
          {/*
            The canvas stays mounted for every non-"idle" status, loading
            included — load() needs a real, already-attached canvas element
            to build the renderer against. Hiding it only while "loading"
            (via a conditional unmount, as an earlier version of this file
            did) pulled the canvas out of the DOM before load() could reach
            it, leaving canvas.current null and the load silently stuck.
          */}
          <canvas
            ref={canvas}
            data-testid="vertex-edit-canvas"
            style={{ width: "100%", height: 220, display: status === "ready" ? "block" : "none", touchAction: "none" }}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const ndcX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
              const ndcY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
              selectGroup(runtime.current?.pick(ndcX, ndcY) ?? null);
            }}
          />
          {status === "ready" ? (
            <>
              {selectedKey ? (
                <div className="space-y-1">
                  <p>Selected vertex at {selectedKey}</p>
                  <div className="grid grid-cols-3 gap-1">
                    {(["x", "y", "z"] as const).map((axis, i) => (
                      <label key={axis}>{axis}<input className="w-full rounded border border-black/20 bg-white px-2 py-1.5 text-xs text-black" type="number" step={0.01}
                        aria-label={`Vertex move ${axis}`} value={move[i]}
                        onChange={(e) => { const v = [...move] as Vec3; v[i] = Number(e.target.value) || 0; setMove(v); }} /></label>
                    ))}
                  </div>
                  <button type="button" className="rounded border px-2 py-1" onClick={applyMove}>Apply move</button>
                </div>
              ) : (
                <p className="opacity-70">Click a point on the model to select it.</p>
              )}
              <div className="flex gap-1">
                <button type="button" className="rounded border px-2 py-1" disabled={history.length === 0} onClick={undo}>Undo</button>
                <button type="button" className="rounded border px-2 py-1" disabled={!vertexEdits} onClick={resetAll}>Reset all vertices</button>
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
