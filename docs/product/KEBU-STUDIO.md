# Kebu Studio — product specification

**Status:** **IN PROGRESS** — Master law: `docs/product/KEBU-STUDIO-MASTER-SPEC.md`. Canva = quality bar only (`KEBU-STUDIO-CANVA-BLUEPRINT.md`).

**Agent rule:** `.cursor/rules/kebu-account-model.mdc` (Studio placement) · Account model: `docs/product/KEBU-ACCOUNT-MODEL.md`

---

## When assigned — development protocol

1. `docs/product/PRODUCT_RULES.md` — five specs · no fake UI · quality gate  
2. **Master:** `docs/product/KEBU-STUDIO-MASTER-SPEC.md`  
3. **Editor maturity map:** `docs/product/KEBU-STUDIO-CANVA-BLUEPRINT.md`  
4. `docs/reference/canva/PRODUCT-BENCHMARK.md` — **quality reference, not clone**  
5. One vertical slice end-to-end → Design QA → audit → next  

**Forbidden:** fake Generate · fake export · “Build Canva” checklist chrome without persistence · copying Canva UI/assets.

---

## Framing for Cursor

**Wrong:** “Build Canva but African” as a checklist clone.

**Right:** **Kebu Studio** = an independent professional creative production platform intended to compete with established professional creative software, with **AI built in**, connected to **Builder → Shop → Reach** — one brand pipeline, not export-and-re-upload silos. Complete every previously approved professional department, including departments Builder does not itself require.

Personal Kebu includes **Studio basic** (free). Premium Studio is a **separate monetization line** ($2–5/mo target).

---

## Create anything (target scope)

When built, Studio should support (slice-by-slice):

Social posts · presentations · flyers · posters · logos · pitch decks · business documents · menus · invitations · album artwork · music covers · videos · thumbnails · advertisements · product photography · packaging concepts · brand identities · website graphics · resumes · proposals · …

---

## AI-native creation

Instead of blank canvas only:

> “I need a launch campaign for my new Senegalese skincare company.”

Studio generates **as editable assets**. User edits visually. Output is structured + brand-token aware — not arbitrary uneditable blobs.

---

## Pipeline (differentiator)

```
Kebu Studio → Builder (site) → Shop (products) → Reach (promote)
```

One continuous creation pipeline — sync brand slice-by-slice.

---

## Build discipline

- One vertical slice at a time · end-to-end only  
- **Forbidden:** fake Studio nav · empty canvas · fake AI  

---

## Current repo (honest)

- `/studio` · `/studio/new` · `/studio/templates` · `/studio/[id]`  
- **Through S16:** crop · copy/snap · resize · PDF/ZIP · uploads (**073**)  
- **S8b:** page timeline · video-seek WebM  
- **S8c-lite:** soundtrack · BPM/beat analysis · beat grid · snap scrub · audio sync on play  
- **Architecture:** composition engine contract (`lib/studio/composition.ts`) + video roadmap (`KEBU-STUDIO-VIDEO-ARCHITECTURE.md`) — Quick Edit / Storyboard / Full Timeline **not CapCut-complete yet**  
- **Corrected 2026-12-23, verified against the actual repo before writing anything new** (this list had drifted): keyframes (`lib/studio/keyframes.ts`, `video-render.ts` — x/y/rotation/opacity/scale, real server interpolation, real easing), auto captions (`app/api/studio/video/[id]/captions/route.ts` — real Whisper ASR when `OPENAI_API_KEY` is set, an honest `ASR_NOT_CONFIGURED` 503 otherwise, plus manual transcript/segment input), live cursors (`studio-live-cursors.tsx`, rendered inside the canvas editor) and folders (`app/api/studio/folders/*`, full create/rename/delete/move-design UI in `studio-design-library.tsx`) **are all real and shipped**, not `NOT` items.
- **Corrected again 2026-12-23:** the video editor's "full multi-track UI" is also substantially real and shipped, not a `NOT` item — a literal "Timeline · multi-track · music-aware" header, add-track buttons for every track kind, per-track mute/solo/lock/volume/remove, drag-to-move/trim/slip clips, Link/Unlink, keyframes and waveform peaks, all wired to real `lib/studio/composition.ts` functions. The one real gap found by reading every button before writing anything — `track.order` was assigned once at creation with no way to move a track up/down afterward — now has `reorderTrack()` plus real ↑/↓ buttons in each track row. See `docs/KEBU_COMPLETION_REGISTRY.md` §17.
- **NOT:** full Africa library — content/licensing breadth (real, properly-licensed African-sourced stock assets), not a code feature; structurally the same as `docs/KEBU-3D-SPACES.md`'s own "Needs a provider" category (owner choice of provider, credentials, budget), not something to build by fabricating placeholder assets. **Conversational mutations** — the one genuinely unbuilt item confirmed before this date — now has its first real slice: "Ask Yande" on the selected canvas layer (`app/components/studio/studio-yande-edit.tsx`, `app/api/studio/canvas-edit-suggestion/route.ts`), deliberately bounded to text/color/fill/opacity/rotation/alignment — never position, size, or a media swap, and always applied through the editor's own normal undo/save path, with real-browser Playwright verification. See `docs/KEBU_COMPLETION_REGISTRY.md` §16.

**Next (assign one):** Design editing depth (fonts/brand) **or** extending conversational mutations beyond one selected layer at a time **or** a real provider/licensing decision for the Africa asset library (owner decision, not an agent build). Same ceiling as pros; easier entry.

See: `KEBU-STUDIO-MASTER-SPEC.md` · `KEBU-STUDIO-VIDEO-ARCHITECTURE.md` · `KEBU-STUDIO-CANVA-BLUEPRINT.md`.
