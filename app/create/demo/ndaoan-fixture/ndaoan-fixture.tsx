"use client";

import { TelevisionRoom, type Channel } from "@/app/components/create/television-room";

/** Original test cards drawn here (no programme photography is invented). */
function card(title: string, a: string, b: string, kind: "bars" | "sun" | "grid") {
  const body =
    kind === "bars"
      ? ["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"].map((c, i) => `<rect x="${i * 92}" y="0" width="92" height="330" fill="${c}"/>`).join("") + `<rect y="330" width="640" height="150" fill="${a}"/>`
      : kind === "sun"
        ? `<rect width="640" height="480" fill="${a}"/><circle cx="320" cy="300" r="140" fill="${b}"/><rect y="300" width="640" height="180" fill="#0b0a12" opacity=".85"/>`
        : `<rect width="640" height="480" fill="${a}"/>` + Array.from({ length: 12 }, (_, i) => `<path d="M${i * 60} 0V480M0 ${i * 44}H640" stroke="${b}" stroke-width="2" opacity=".5"/>`).join("") + `<circle cx="320" cy="240" r="150" fill="none" stroke="${b}" stroke-width="8"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">${body}<text x="320" y="430" text-anchor="middle" font-family="Georgia" font-size="40" fill="#fff">${title}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const CHANNELS: Channel[] = [
  { src: card("NDAOAN House", "#1a1612", "#d4a017", "bars"), alt: "House ident", copy: "Test card · NDAOAN House", group: "Idents" },
  { src: card("Harbour at dusk", "#2a1d3d", "#f2a65a", "sun"), alt: "Last Crossing", copy: "Short film · placeholder card", group: "Shorts", href: "https://example.com/last-crossing" },
  { src: "/templates/kdirection/cabin-stills/landscape-1.webp", alt: "KD001", copy: "K-Direction cabin · rendered in KEBU", group: "Partners" },
  { src: card("Study 01", "#0f2b2b", "#7fd1c7", "grid"), alt: "Study 01", copy: "Camera study", group: "Film studies" },
  { src: "/templates/kdirection/cabin-stills/landscape-4.webp", alt: "The label", copy: "K-Direction · rendered in KEBU", group: "Partners" },
];

export function NdaoanFixture() {
  return (
    <main data-fixture="ndaoan" style={{ background: "#130f0c", color: "#ffe0bc", minHeight: "100svh", padding: 16 }}>
      <TelevisionRoom heading="NDAOAN House · Screening room" channels={CHANNELS} />
    </main>
  );
}
