# KEBU 3D spaces — what is native, what needs a provider, what is next

A **space** is an editable 3D environment any business can author in Builder (gallery layout "3D space") or generate with Build It For Me (`spacePreset`). K-Direction's cabin is the first flagship built on it; the restaurant preset shows the same engine serving a different business (hotels, shops, galleries next).

Source: `lib/create/immersive-space.ts` (spec, presets, camera math) · `lib/create/immersive-space-three.ts` (procedural builder, GLB export) · `app/components/create/immersive-space-stage.tsx` (renderer) · `space-section.tsx` (Builder block) · `immersive-space-inspector.tsx` (editor) · `cabin.tsx` (K-Direction).

## Native and owned (implemented, locally verified)

- Versioned JSON spec, validated with plain-language errors; a damaged saved space never blocks a site from loading.
- Original procedural geometry and canvas-drawn materials (quilted leather, walnut grain, carpet, panels, terrazzo). No downloaded models, photos or textures.
- PBR materials (colour, roughness, metalness), studio environment reflections, interior lights, daylight with static shadows, exposure; day / sunset / night skies.
- Layout generators (aircraft seats/windows/consoles/door; room tables/chairs/pendants/windows/counter) plus author primitives (box, cylinder, sphere, plane, arch).
- Chapters: camera per chapter, eased camera flights with a lift, look-around (drag, tilt, arrow keys), 3D-pinned hotspots, click-to-fly, menu and Previous/Next.
- "Use this view" saves the current camera to a chapter from the Builder preview. Chapters may carry a separate portrait camera for phones.
- Live screens: any \`television\` object exposes its glass corners; the stage pins live HTML (pictures, links) onto it with a perspective-correct matrix3d. Used by the 3D television room block (NDAOAN House).
- Furniture library: seats, consoles, doors, windows, tables, chairs, pendants, counter, television, sofa, rug, floor lamp, shelf.
- Export GLB (opens in Blender) and JSON; import JSON.
- Original stills: `ImmersiveSpaceStage.captureStill()` renders a chapter to WebP with marker positions; `scripts/render-space-stills.mjs` batch-renders every chapter in landscape and portrait (K-Direction's Lite view uses these).
- Accessibility: every chapter reachable without the canvas; text view; reduced motion jumps instead of flying; markers duplicate menu buttons and stay out of the tab order.
- Performance: render-on-demand, static shadow map, slow GPUs automatically drop ambient animation and resolution; no WebGL or Data Saver → text view (or K-Direction's Lite view).

- **Media surfaces + rules + timelines** (`lib/create/space-interactions.ts`): content on any screen object, when→if→do rules, keyframed timelines driven by time, scroll or chapters; edited without code in the inspector; runtime in `app/components/create/space-surfaces.tsx`.
- **Packages** (`lib/create/space-package.ts`): environment / object kit / animation as validated `.kebu-space.json`, saved to the site library and published via the Creative Assets marketplace (kinds environment / model / animation); merged back with id remapping.
- **Still rendering** (`renderStill` on the stage, `space-render-panel.tsx`): any view/size/aspect, transparent product renders, screen content composited, desktop + mobile pairs, light-view stills stored in `space.stills`.
- **Importing an author's own GLB/glTF as a "model" object** (the same validated, size-capped Model Import pipeline the standalone viewer uses, not a new upload path), with **geometry/vertex editing** (select, move, undo a real vertex-position group, part-scoped so two parts sharing identical local coordinates never collide), **material and part-level overrides** (tint/rough/metal by the file's own material names; show/hide by its own node names), **rigging/skeletal animation** (a real `AnimationMixer` plays one of the file's own clips, an optional second clip blended in by weight, and pause/scrub to an exact point instead of looping), and **morph targets / blend shapes** (a named, 0–1-weighted static deformation per the file's own `targetNames`, e.g. a product's own "Squish" or "Open" shape) — real, browser-pixel-verified, not interface-only. Honest limits: one rig-blend layer (no live crossfade when switching which clip is selected — the whole scene rebuilds on every edit, so there's no "previous frame" to transition from), no multi-clip blending beyond two, no retargeting, morph weights are a static pose (not animated over time). See `docs/STUDIO-IMMERSIVE-CHECKLIST.md` for exact test counts and evidence.
- **Rendering**: a still-render UI reachable from both Builder (`space-section.tsx`'s gallery block) and Studio (`/studio/3d-renders`, direct URL — not yet wired into `StudioWorldNav`), and a **flythrough video export** (browser-native `canvas.captureStream` + `MediaRecorder`, WebM only) that flies the camera through a space's own chapters using the exact same eased motion the live chapter navigation already uses, from the same shared render panel in both places. Honest limits: video capture is the WebGL canvas only — no per-frame screen-content compositing (stills do composite screens) and no surrounding chapter-text/nav chrome; mp4 isn't offered (real-world `MediaRecorder` mp4 support is inconsistent across browsers).
- **Keyframed object animation**: three one-click presets (Swing/Spin/Drift) AND a full manual keyframe editor (add/remove/retime any keyframe's position, turn and easing) across all 6 of the shared `motion-core.ts` easing curves (linear, ease in/out, ease in-out, smooth, hold). No drag-to-scrub playhead UI yet — a keyframe's own time is a number field, not a draggable timeline position.
- **Real physics** (`lib/create/immersive-space-three.ts`'s `buildPhysicsWorld`, a real cannon-es rigid-body simulation — gravity, collision, a distance-constraint tether, restitution/friction — not a cosmetic preset): box/sphere/cylinder/model objects can fall, collide with the room and with each other, and hang/swing from a fixed anchor. Headlessly unit-tested against the real physics engine and browser-pixel-verified (a dropped object visibly falls and settles). Honest limit: the room is approximated as its own flat outer bounding box for collision purposes — a curved fuselage wall is not matched exactly.

## Needs a provider (not faked)

- Photoreal image-to-3D / text-to-3D and generated textures: adapter slot in the creative generation engine; needs owner choice of provider, credentials and budget approval.

## Not built yet (next batches)

- A visual drag-to-scrub timeline/playhead UI for object animation (today's keyframe editor is numeric, not a draggable timeline).
- Multi-clip blending beyond two clips, and a live crossfade when switching which rig clip is selected (today's blend is two clips at a fixed author-set weight, not a runtime transition).
- Free camera-path editor (beyond flying between each chapter's own authored camera, in chapter order), per-frame screen-content compositing in a recorded video, shared Studio asset library for spaces, Brand Kit colours applied to materials, a Studio nav/dashboard entry for `/studio/3d-renders` (direct URL only today).
- Hosted verification on a saved project and real-device performance numbers.
