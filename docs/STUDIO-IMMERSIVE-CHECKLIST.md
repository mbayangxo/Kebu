# Studio → Builder immersive delivery: master checklist

Branch `work/studio-immersive-native` (PR #33). Status key:
- **GREEN**: implemented and verified, with the evidence named here.
- **YELLOW**: partial, untested, or waiting on integration.
- **RED**: missing or blocked.

Existing code is not enough for GREEN. Hosted and browser acceptance must be named explicitly. JOKO, shop checkout and payments are out of scope and untouched.

Last audited: 2026-12-16 (Claude), after reading ChatGPT's 20 commits and PRs #31, #32 and #33.

## 0. Integration and CI

| Item | Status | Evidence / gap |
| --- | --- | --- |
| #32's files are in this branch | GREEN | `scene-tracks.ts`, `track-editor.tsx` and `scene-tracks.test.ts` are present. #31 and #32 are superseded by #33. |
| Typecheck, lint (0 errors), unit tests | GREEN locally | `tsc` OK. Vitest: 7627 passed and 1 failed before the fix (`may-live-render`). That test is fixed in `13c0318`. |
| Required gates CI | YELLOW | Fixed defect pushed in `c93482a`. Waiting on the CI rerun. |
| Exact Vercel preview E2E | YELLOW | Preview CSP fixed in `0c37fe2`. The fixture probe now skips on previews (`c93482a`); locally 17/17 pass. The shop smoke test returns **503**. That's payments, so it's **not touched**. Owner needs to check the preview env. |
| Production `next build` | YELLOW | Can't run in this sandbox because Google Fonts is blocked. It relies on the Vercel preview build. |
| Four newer `kebu-completion-audit-oct13` commits | BLOCKED by scope | They're JOKO webhook changes, so they aren't merged here. `workspace:check` reports "behind 4" for that reason. |

## 1. Image Studio

| Item | Status | Evidence / gap |
| --- | --- | --- |
| Layered editing (Studio canvas documents, Builder collage layers) | YELLOW | Code exists (`lib/studio/canvas-document.ts`, `builder-layers-panel.tsx`). Not re-verified in a browser in this session. |
| Compositing | YELLOW | Studio canvas layers exist. No dedicated blend-mode audit. |
| Background removal / photographic cutouts | RED → in progress | No implementation found. Building the native Cutout Studio (below). |
| Masking | YELLOW | KCD has shape masks only (`ellipse/diamond/arch`). No pixel masks. |
| AI image generation | RED (provider) | Only the structured layout generator exists (`lib/generation/provider.ts`, Anthropic or OpenAI-compatible text). It has no pixel generation adapter. Needs a provider and credentials. |

## 2. Video Studio

| Item | Status | Evidence / gap |
| --- | --- | --- |
| Timeline, trimming, transitions | YELLOW | `lib/studio/timeline*.ts`, `keyframes.ts addTransition`, collage clip in/out. Not browser-verified this session. |
| Video-to-scroll | YELLOW | `SceneStudio` Clip scrubs by scroll; `videoTime` is unit tested. Needs a browser check. |
| Camera motion on video | RED | No pan/zoom keyframes on video layers outside scene tracks. |
| AI video generation | RED (provider) | No adapter. Needs a provider and credentials. |

## 3. Motion Studio

| Item | Status | Evidence / gap |
| --- | --- | --- |
| Independent layers and keyframes with easing | YELLOW | `scene-tracks.ts` (8 tracks, 20 frames, 5 eases) plus `TrackEditor`; unit tested. There are three overlapping motion models (`scene-tracks`, `immersive-motion-core`, `studio/keyframes`) and they need consolidating. |
| `ImmersiveMotionLayer` | YELLOW | Added in #33 but **not used anywhere**. |
| Parallax, pinned scenes | YELLOW | `SceneStudio` timeline mode uses a sticky stage. May collage parallax exists. |
| Motion typography, animated backgrounds | YELLOW | Text tracks exist; there are no per-character typography presets. |
| Gestures, interactive objects | YELLOW | Swipe and arrow keys in `SceneStudio`; DKLNS drag wall. |
| Reduced motion | YELLOW | Honoured in `SceneStudio`, `sampleMotion` and `MayStory`. Needs a full-site audit. |

## 4. 3D Studio

| Item | Status | Evidence / gap |
| --- | --- | --- |
| Model import | YELLOW | OBJ only (≤20k vertices, ≤6k faces) via `model-stage.tsx` and `webgl-stage`. No glTF/GLB. |
| Materials and textures | RED | Flat shading only. |
| Lighting | YELLOW | One light-intensity value. |
| Camera paths | YELLOW | Named presets via `camera`. |
| Interactive hotspots | YELLOW | Gallery hotspots exist; there are none on 3D models. |
| Photorealistic environments / model creation | RED (provider) | Image-to-3D needs an external model. |

## 5. Shared assets, saving, versions, transfer

| Item | Status | Evidence / gap |
| --- | --- | --- |
| Shared asset library | YELLOW | Studio assets page plus the Builder `SiteAssetsPanel`. Not verified as one library across both. |
| Persistent saving, version history | YELLOW | `design-versions.ts`, `builder-version-history-panel.tsx`. Hosted save/reopen not verified this session (needs an authenticated QA account). |
| Studio → Builder asset transfer | YELLOW | `send-to-builder` paths exist. Not verified end to end. |
| AI assets reach Builder and stay editable | RED | No pixel-generation provider configured. |

## 6. Builder modes and parity

| Item | Status | Evidence / gap |
| --- | --- | --- |
| Traditional, Immersive and Hybrid modes | YELLOW | `website-schema.ts` has the `experience` enum. Not checked against Build It For Me output. |
| Editor and published parity | YELLOW | Shared `SceneStudio` and `Layers` components are used for both. Needs browser parity screenshots. |
| Custom domains | YELLOW | Routing code and tests exist. Hosted domain check needs owner DNS access. |

## 7. Flagship sites

| Site | Status | Gap |
| --- | --- | --- |
| May Lècor | YELLOW | Live composition, `may-front` collage, navigation and saved-photo fix. Behance-level techniques (animated animals, illustrated navigation, May's World shop motion) still need owner review. Shop checkout is out of scope. |
| K-Direction | YELLOW | Cabin and boarding pass interactions exist (`15764f8`). A photorealistic cabin needs real 3D or photographic assets. |
| NDAOAN House | YELLOW | TV channels and cinema exist (`dfc1dce`, `6a8d0f5`). |
| DKLNS | YELLOW | Draggable campaign wall and keyboard index exist. |
| For The Mayjor Good | RED | `kebu-sites/collection/Mayjor-Good.html` is 167 bytes. Mayjor Good runs as May's site page. |

## Genuine external blockers

1. Pixel image, video, image-to-3D and segmentation generation: these need provider selection plus credentials (`CREATIVE_MEDIA_*`). Adapters are kept replaceable, and the "not configured" state is shown to users, never faked.
2. Authenticated hosted save/reopen/publish and custom-domain acceptance: these need a QA login and DNS access.
3. Shop smoke test 503 on the preview: payments scope, so the owner has to decide.
4. Production promotion: held by `docs/WORKSPACE_CONTINUITY.md`.
