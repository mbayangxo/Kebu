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

## Needs a provider (not faked)

- Photoreal image-to-3D / text-to-3D and generated textures: adapter slot in the creative generation engine; needs owner choice of provider, credentials and budget approval.

## Not built yet (next batches)

- Importing GLB/OBJ meshes into a space as objects (the model viewer exists separately).
- Mesh editing, rigging / skeletal animation, morph targets, keyframed object animation, physics/collisions.
- Free camera-path editor (beyond one camera per chapter), video render export and a still-render button inside Studio (stills currently come from the script), shared Studio asset library for spaces, Brand Kit colours applied to materials.
- Hosted verification on a saved project and real-device performance numbers.
