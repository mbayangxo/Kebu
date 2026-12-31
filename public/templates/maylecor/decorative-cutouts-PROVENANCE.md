# decorative-cutout-gold-portrait.png / decorative-cutout-pink-portrait.png provenance

Added 2026-12-31 for the Behance-reference "small floating photo-cutout decoration with
caption" technique (scrapbook staging, torn-paper transitions, bold outlined titles — see
`docs/KEBU_DEFERRED_ITEMS_LEDGER.md` D72/D74/D80/D81). These are real photo cutouts of May
Lècor herself, not vector icons or stock props.

Both are crops of the two artist-supplied JPEGs already recorded in
`public/may-design-draft/artist/provenance.json` (`gold-portraits.jpeg`, `pink-portrait.jpeg`
— real photographs, no generated faces, bytes preserved from the artist's own upload):

- `decorative-cutout-gold-portrait.png` — a 341×432 crop of `gold-portraits.jpeg`'s top-right
  panel (one of that file's own four photos), background-removed with the real local MODNet
  portrait-segmentation model (`Xenova/modnet`, the same model
  `lib/create/segmentation-engine.ts`'s `autoSegmentPortrait` uses — this file applies the
  identical model directly via `lib/create/cutout-mask.ts`'s shared mask/crop/feather
  primitives, not a second pipeline), then cropped to visible bounds with a 14px transparent
  pad for outline headroom (matching D80's "tighter pad" fix for the hero subject cutout).
- `decorative-cutout-pink-portrait.png` — a 521×640 crop of `pink-portrait.jpeg` (head,
  fascinator hat and shoulders), background-removed and padded the same way.

Both confirmed by direct alpha-channel inspection (not assumed): the background is genuinely
transparent at the frame edges, hair/fascinator detail is preserved at the cut edge (no hard
rectangular crop), and the real `silhouette-outline.tsx` ring-outline system renders a clean
ring that follows the actual segmented silhouette on both — not a bounding-box approximation.
