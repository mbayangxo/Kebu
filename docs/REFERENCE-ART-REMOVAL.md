# Reference artwork: replacement and removal plan

The Behance "Legally Blonde" project (https://www.behance.net/gallery/189327258/longrid-blondinka-v-zakone) is a **motion and technique reference only**. Its artwork is not ours to publish.

## Found (Dec 16, 2026)

These files were copied from the reference's Tilda CDN (see `LEGALLY_BLONDE_TILDA_TO_LOCAL` in `lib/create/legally-blonde-defaults.ts`):

| File | Content |
| --- | --- |
| `public/templates/legally-blonde/macbook.png` | Film character image and laptop |
| `public/templates/legally-blonde/cutout-left.png`, `cutout-right.png` | Scale pans (law books, fashion items) |
| `public/templates/legally-blonde/cutout-sparkle.png`, `cutout-accent.png` | Scale pillar and beam |
| `public/templates/legally-blonde/title-logo.svg` | Reference wordmark |
| `public/templates/legally-blonde/hero-photo.png` | Reference graphic |
| `public/templates/legally-blonde/background.png` and `public/templates/maylecor/paper-texture-bg.png` | Pink paper texture (byte-identical copies) |

## Done in this change (non-destructive)

- **No default or seed uses reference art any more.**
  - `defaultLegallyBlondeHeroProps()` (the cutout engine showcase) now starts with a text title, empty art slots and an original texture.
  - May's template and gallery defaults use `KEBU_ORIGINAL_COLLAGE_ASSETS.backgroundLayer` (`/templates/maylecor/pink-paper-original.webp`), a procedurally generated original texture (generator in `scripts/make-original-paper-texture.py`).
  - Studio's "new" page mosaic no longer shows the reference graphic.
- **Owner-only templates are enforced server-side.** `/create/demo/[slug]` returns "not found" for owner-portfolio templates unless the viewer is the portfolio owner (`lib/create/demo-template-access.ts`, tests in `tests/create/demo-template-access.test.ts`). Previously any signed-in user could open them.
- **Files kept for now.** Saved projects in the database may still point at these paths, directly or through the Tilda URL map. Deleting the files would break those pages without warning.

## Remaining steps (need owner approval and database access)

1. **Read-only audit:** list saved projects, published snapshots and `website_versions` that reference `/templates/legally-blonde/`, `/templates/maylecor/paper-texture-bg.png` or `static.tildacdn.com`.
2. For each referencing project, swap in the owner's own art or the original texture through the normal save path. That records a version, so it can be reversed.
3. Once the audit shows no live references, delete the files in a normal commit. History is not rewritten; earlier commits stay as they are.
4. Keep the Behance URL in docs as inspiration only.
