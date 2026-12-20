"use client";

import { InteractiveGallery } from "@/app/components/create/interactive-gallery";

/** The "campaign-wall" gallery layout (website-schema.ts) is a reusable Builder
 * block/Build It For Me option, not tied to any one business. Original test-card
 * art, drawn as static SVGs under public/fixtures/campaign-wall-gallery/ (no real
 * customer photography is invented). InteractiveGallery only accepts https:// or
 * site-relative "/" image sources, so these are real files, not data URIs. */
const ART = "/fixtures/campaign-wall-gallery/";

const ITEMS = [
  { src: ART + "launch-key-art.svg", alt: "Launch key art", group: "Artwork", copy: "Original key art · campaign one", href: "https://example.com/launch" },
  { src: ART + "cover-concept.svg", alt: "Cover concept", group: "Artwork", copy: "Original key art · campaign two" },
  { src: ART + "teaser-cut.svg", alt: "Teaser cut", group: "Motion", copy: "30-second teaser edit", href: "https://example.com/teaser" },
  { src: ART + "launch-film.svg", alt: "Launch film", group: "Motion", copy: "Launch day motion piece" },
  { src: ART + "behind-the-scenes.svg", alt: "Behind the scenes", group: "Motion", copy: "Process edit for socials" },
  { src: ART + "press-portrait.svg", alt: "Press portrait", group: "Portraits", copy: "Press & bookings portrait" },
];

export function CampaignWallFixture() {
  return (
    <main data-fixture="campaign-wall" style={{ background: "#e0ff21", color: "#141414", minHeight: "100svh", padding: 16 }}>
      <InteractiveGallery layout="campaign-wall" heading="Campaign wall" items={ITEMS} />
    </main>
  );
}
