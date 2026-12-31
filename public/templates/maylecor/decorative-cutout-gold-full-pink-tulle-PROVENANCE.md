# decorative-cutout-gold-full.png / decorative-cutout-gold-profile.png / decorative-cutout-pink-tulle.png provenance

Added 2026-12-31, the owner's "do more" follow-on to `decorative-cutouts-PROVENANCE.md` — three
more real photo cutouts of May Lècor herself, from the same already-provenance-confirmed shoots,
not vector icons or stock props:

- `decorative-cutout-gold-full.png` (662×1464) — the left, full-standing-body panel of
  `gold-portraits.jpeg` (same source file as the existing gold close-up cutout; this is a
  different, previously-unused panel of the same four-photo contact sheet).
- `decorative-cutout-gold-profile.png` (341×513) — `gold-portraits.jpeg`'s middle-right panel
  (side profile near a candle).
- `decorative-cutout-pink-tulle.png` (590×505) — the bottom-right panel of
  `public/templates/maylecor/press-photoshoot-contact-sheet.png` (the same contact sheet
  `press-photoshoot-PROVENANCE.md` documents; this is a different panel from the one now used as
  `press-photoshoot.png` itself).

All three were background-removed with the same real local MODNet portrait-segmentation model
used for the original two cutouts (`Xenova/modnet`), applied through the shared
`lib/create/cutout-mask.ts` crop/feather/decontaminate primitives (same approach as
`decorative-cutouts-PROVENANCE.md` already documents — no second pipeline). One additional real
step was needed and applied to all three: MODNet occasionally leaves a small disconnected
false-positive "island" elsewhere in the frame (background texture mistaken for foreground) next
to the real, much larger main-subject blob — a connected-component filter (plain flood fill, kept
only the single largest component) removed these before feathering/cropping. Confirmed on
`gold-full` specifically: a first pass left a stray fragment of background rose/frame at the
bottom-left corner, visible when checkerboard-composited; the component filter removed it
cleanly, re-verified by a second checkerboard composite.

All three confirmed by direct checkerboard-composite inspection (not the Read tool's own raw PNG
preview, which does not alpha-composite and can misleadingly appear opaque): genuinely
transparent at the frame edges, with soft, semi-transparent tulle/hair detail preserved at the cut
edge, not a hard rectangular crop.
