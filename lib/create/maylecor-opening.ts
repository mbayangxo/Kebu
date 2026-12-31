import { outlineStyleSchema } from "./outline-style";
import type { WebsiteDefinition } from "./website-schema";

const asset = (name: string) => `/local-maylecor-opening/${name}`;
const paperOutline = outlineStyleSchema.parse({
  enabled: true,
  color: "#fff2db",
  width: 3,
  smoothing: 0.15,
});

const layers = [
  { id: "manhattan", src: asset("manhattan.webp"), alt: "Manhattan across the Hudson", leftPct: 26, topPct: 56, widthPct: 77, zIndex: 3, parallaxRole: "city" },
  { id: "architecture", src: asset("architecture.png"), alt: "Foreground waterfront apartment building", leftPct: 67, topPct: 70, widthPct: 32, zIndex: 6, parallaxRole: "city" },
  { id: "ink-paper", src: asset("ink-paper.png"), alt: "Deep plum paper overlay", leftPct: -5, topPct: 101, widthPct: 80, zIndex: 9 },
  { id: "may-standing", src: asset("may-cutout.png"), alt: "May Lècor standing in a burgundy dress and black bow heels", leftPct: 13, topPct: 12, widthPct: 15.7, zIndex: 12, outline: paperOutline },
  { id: "wreath", src: asset("wreath.png"), alt: "May Lècor typographic seal", leftPct: 84, topPct: 8, widthPct: 11, rotate: 12, zIndex: 14 },
  { id: "print-star", src: asset("print-star.png"), alt: "Paper star", leftPct: 60, topPct: 57, widthPct: 5, rotate: -12, zIndex: 13 },
  { id: "artist-name", kind: "text", src: "", text: "MAY LÈCOR", fontFamily: "editorial", fontSize: 184, textColor: "#530d2c", outlineColor: "#fff1dc", outlineWidth: 4, leftPct: 34, topPct: 19, widthPct: 62, zIndex: 11 },
  { id: "artist-caption", kind: "text", src: "", text: "Music from New York", fontFamily: "serif", fontSize: 37, textColor: "#530d2c", leftPct: 35, topPct: 45, widthPct: 50, zIndex: 11 },
  { id: "second-title", kind: "text", src: "", text: "MUSIC IN MOTION", fontFamily: "editorial", fontSize: 117, textColor: "#fff1dc", leftPct: 106, topPct: 69, widthPct: 64, zIndex: 21 },
];

const travel = {
  manhattan: { x: -105, y: -266 },
  architecture: { x: -22, y: -202 },
  "ink-paper": { x: 0, y: -395 },
  "may-standing": { x: 0, y: -20 },
  wreath: { x: 56, y: -83 },
  "print-star": { x: -41, y: -108 },
  "artist-name": { x: -600, y: -295 },
  "artist-caption": { x: -580, y: -100 },
  "second-title": { x: -600, y: 0 },
};

/** Owner review composition made from native collage layers. The photo assets are private to the local review. */
export function maylecorOpeningDefinition(): WebsiteDefinition {
  return {
    schemaVersion: "website-v1",
    title: "May Lècor",
    theme: { primary: "#530d2c", accent: "#ec437e", text: "#291824", background: "#f5d7cd", fontDisplay: "Georgia", fontBody: "Arial", radius: "sharp", spacing: "comfortable" },
    pages: [{
      slug: "home",
      title: "Home",
      sections: [{
        id: "maylecor-opening",
        type: "legally-blonde-hero",
        props: {
          title: "May Lècor",
          subtitle: "Music from New York",
          brandLabel: "May Lècor",
          accentColor: "#f5d7cd",
          backgroundLayer: asset("sky.webp"),
          titleLogo: "",
          cutoutLeft: "",
          cutoutRight: "",
          cutoutAccent: "",
          heroPhoto: "",
          macbook: "",
          showNavigation: false,
          socialRailVisible: false,
          scrollMode: "parallax",
          motionEnabled: true,
          sectionMinHeightPx: 710,
          extraCutouts: layers,
          layerScroll: travel,
          layerWidthScale: { "ink-paper": 1.4 },
          deviceOverrides: {
            mobile: {
              sectionMinHeightPx: 700,
              layerPositions: {
                "may-standing": { leftPct: 28, topPct: 29 },
                manhattan: { leftPct: 1, topPct: 66 },
                architecture: { leftPct: 63, topPct: 74 },
                "artist-name": { leftPct: 7, topPct: 11 },
                "artist-caption": { leftPct: 8, topPct: 23 },
                wreath: { leftPct: 82, topPct: 6 },
                "second-title": { leftPct: 85, topPct: 81 },
              },
              layerScales: { "may-standing": 2.55, architecture: 1.1, wreath: 1.1 },
              layerZIndex: { "second-title": 11 },
              layerScroll: {
                ...travel,
                "ink-paper": { x: 0, y: -600 },
                "second-title": { x: -600, y: 0 },
              },
            },
          },
        },
      }, {
        id: "maylecor-opening-end",
        type: "text",
        props: { heading: "May Lècor", body: "Music and visuals from New York." },
      }],
    }],
  };
}
