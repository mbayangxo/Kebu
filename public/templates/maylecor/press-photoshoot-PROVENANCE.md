# press-photoshoot.png — real bug found and fixed (2026-12-31)

`press-photoshoot.png` (already recorded as real, provenance-confirmed May Lècor press
photography — see `docs/KEBU_DEFERRED_ITEMS_LEDGER.md` D74) was, until this fix, the raw
**4-panel contact sheet** of the shoot — a 1536×1024 grid of four distinct photographs, in the
same shape as `public/may-design-draft/artist/gold-portraits.jpeg`. It was never meant to be
shown as a single photo, but was being used that way in at least seven real places across the
codebase (`app/components/create/label-flight.tsx`, `app/api/may-press/route.ts`,
`app/create/demo/dklns-fixture/dklns-fixture.tsx`, `lib/create/mayjor-good-site.ts`,
`lib/create/house-catalogue.ts`, `lib/create/website-schema.ts`'s schema-level `pressImage`
default, and `lib/create/kdirection-defaults.ts`), including as a CSS `background: ... cover`
image in `app/components/create/artist-story.css`'s `.may-media`. Rendered at typical sizes, the
grid lines and duplicated small figures read as a confusing, low-detail, "doesn't make sense"
image — this is almost certainly a real root cause behind owner reports of a hero/press photo
looking blurry or wrong, independent of the two intentionally-built decorative cutouts.

Fix: the full original contact sheet is preserved unchanged at
`press-photoshoot-contact-sheet.png` (1536×1024, real pixels, nothing re-generated) — it holds
three more real, unused photos of May in the same ball gown (close-up with ruffled sleeve,
seated with hand at chin, profile glance) that are good candidates for further decorative cutouts
later, the same way `gold-portraits.jpeg`'s four panels were already partially mined.
`press-photoshoot.png` itself now holds only the top-right panel — the full-length standing shot
of the ball gown against the rose/column backdrop ("the long one with all the ruffles") — cropped
at the measured real gutter boundary (not an assumed half-split: the actual grid line sits at
x≈790–794, y≈514–518, confirmed by sampling near-white pixel runs), so the crop has no sliver of
an adjacent panel at its edge. 739×513, same bytes/colors as the original shoot, no upscaling,
no segmentation applied (unlike the decorative cutouts, this stays a flat rectangular photo —
no customer request for a cutout treatment on this specific image was made).

`.may-media`'s tint was also changed from a generic black-to-near-black gradient
(`linear-gradient(#0004,#240011ce)`) to one sampled from the photo's own deep-rose backdrop
(`rgba(101,15,32,...)`) — color-matching the overlay to the dress/backdrop instead of an
unrelated dark tone, and the background-position was set to `50% 20%` so the subject's face and
shoulders stay in frame at wide/short viewports instead of being cropped by `cover` at center.
