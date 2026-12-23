"use client";

import { CampaignBoard, type BoardItem } from "@/app/components/create/campaign-board";

/** Original poster cards drawn here, plus May Lècor's own artwork and KEBU renders. */
function poster(title: string, bg: string, fg: string, shape: "circle" | "stripe" | "type") {
  const art = shape === "circle" ? `<circle cx="300" cy="330" r="190" fill="${fg}"/>`
    : shape === "stripe" ? Array.from({ length: 9 }, (_, i) => `<rect x="0" y="${i * 90}" width="600" height="40" fill="${fg}" opacity="${0.3 + i * 0.07}"/>`).join("")
    : `<text x="40" y="520" font-family="Arial Black,Arial" font-weight="900" font-size="230" fill="${fg}" letter-spacing="-18">DK</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="${bg}"/>${art}<text x="40" y="740" font-family="Arial" font-weight="900" font-size="54" fill="${fg}" letter-spacing="-2">${title}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const ITEMS: BoardItem[] = [
  { src: "/templates/maylecor/yaw-laa-taan-cover.png", alt: "Yaw Laa Taan", group: "Artwork", copy: "Single artwork · May Lècor", href: "https://www.maylecor.com/music" },
  { src: "/templates/maylecor/yaw-lyric.mp4", alt: "The lyric cut", group: "Motion", copy: "Gold lettering and performance" },
  { src: "/templates/maylecor/press-photoshoot.png", alt: "May Lècor", group: "Portraits", copy: "Artist portrait · Press enquiries", href: "https://www.maylecor.com/press" },
  { src: poster("NEW DIRECTION", "#111111", "#e0ff21", "type"), alt: "New Direction", group: "Campaigns", copy: "Campaign system · posters and outdoor" },
  { src: "/templates/kdirection/cabin-stills/landscape-2.webp", alt: "KD001 cabin", group: "3D", copy: "K-Direction · rendered in KEBU" },
  { src: poster("DAKAR NIGHTS", "#ff2a6d", "#111111", "circle"), alt: "Dakar Nights", group: "Campaigns", copy: "Tour poster series" },
  { src: "/templates/maylecor/hero-collage.png", alt: "After Dark collage", group: "Artwork", copy: "Collage direction" },
  { src: poster("SIGNAL", "#e8e2d4", "#111111", "stripe"), alt: "Signal", group: "Identity", copy: "Identity study" },
  { src: "/templates/kdirection/cabin-stills/landscape-4.webp", alt: "The label door", group: "3D", copy: "K-Direction · rendered in KEBU" },
];

export function DklnsFixture() {
  return (
    <main data-fixture="dklns" style={{ background: "#e0ff21", minHeight: "100svh" }}>
      <CampaignBoard heading="DKLNS · Campaign board" items={ITEMS} />
    </main>
  );
}
