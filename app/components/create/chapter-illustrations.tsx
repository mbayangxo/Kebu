/**
 * Original flat editorial illustrations for visual chapters. Each scene is
 * three layers (back, main, detail) so the chapter can move them at
 * different depths. Colours come from CSS variables (--ch-a accent,
 * --ch-b deep, --ch-c light) so every site's palette applies.
 */
import type { ReactNode } from "react";

export const CHAPTER_ART = ["school", "meal", "clinic", "groceries", "home", "jobs", "art", "mission", "stories"] as const;
export type ChapterArt = (typeof CHAPTER_ART)[number];

type Layers = { back: ReactNode; main: ReactNode; detail: ReactNode };

const A = "var(--ch-a)", B = "var(--ch-b)", C = "var(--ch-c)";

const SCENES: Record<ChapterArt, Layers> = {
  school: {
    back: <><circle cx="200" cy="210" r="150" fill={C} /><rect x="60" y="300" width="280" height="14" rx="7" fill={B} opacity=".18" /></>,
    main: (
      <g>
        <rect x="128" y="120" width="144" height="178" rx="34" fill={A} />
        <rect x="150" y="96" width="100" height="44" rx="22" fill="none" stroke={B} strokeWidth="12" />
        <rect x="150" y="196" width="100" height="62" rx="16" fill={B} opacity=".9" />
        <rect x="186" y="186" width="28" height="22" rx="6" fill={C} />
      </g>
    ),
    detail: (
      <g>
        <g transform="rotate(-18 92 150)"><rect x="70" y="120" width="44" height="62" rx="6" fill={B} /><rect x="76" y="128" width="32" height="6" rx="3" fill={C} /></g>
        <g transform="rotate(32 318 140)"><rect x="312" y="80" width="12" height="110" rx="6" fill={B} /><path d="M312 190 l6 18 l6 -18z" fill={A} /></g>
        <circle cx="320" cy="250" r="10" fill={A} /><circle cx="86" cy="250" r="6" fill={B} />
      </g>
    ),
  },
  meal: {
    back: <><circle cx="200" cy="215" r="150" fill={C} /></>,
    main: (
      <g>
        <path d="M100 200 h200 a100 90 0 0 1 -200 0z" fill={A} />
        <rect x="92" y="190" width="216" height="18" rx="9" fill={B} />
        <ellipse cx="200" cy="300" rx="70" ry="10" fill={B} opacity=".2" />
      </g>
    ),
    detail: (
      <g fill="none" stroke={B} strokeWidth="9" strokeLinecap="round">
        <path d="M160 160 c-14 -20 14 -30 0 -54" />
        <path d="M200 156 c-14 -20 14 -30 0 -60" />
        <path d="M240 160 c-14 -20 14 -30 0 -54" />
        <path d="M318 110 c18 26 18 40 0 46 c-18 -6 -18 -20 0 -46z" fill={A} stroke="none" />
      </g>
    ),
  },
  clinic: {
    back: <><rect x="70" y="70" width="260" height="260" rx="130" fill={C} /></>,
    main: (
      <g>
        <rect x="170" y="110" width="60" height="180" rx="16" fill={A} />
        <rect x="110" y="170" width="180" height="60" rx="16" fill={A} />
      </g>
    ),
    detail: (
      <g>
        <path d="M300 112 c0 -16 22 -16 22 0 c0 -16 22 -16 22 0 c0 16 -22 28 -22 34 c0 -6 -22 -18 -22 -34z" fill={B} />
        <path d="M80 250 q0 50 40 50 q40 0 40 -40" fill="none" stroke={B} strokeWidth="9" strokeLinecap="round" />
        <circle cx="160" cy="256" r="12" fill={B} />
      </g>
    ),
  },
  groceries: {
    back: <><circle cx="200" cy="220" r="148" fill={C} /></>,
    main: (
      <g>
        <path d="M120 160 h160 l-14 150 h-132z" fill={A} />
        <path d="M160 160 v-20 a40 40 0 0 1 80 0 v20" fill="none" stroke={B} strokeWidth="10" />
      </g>
    ),
    detail: (
      <g>
        <circle cx="168" cy="140" r="26" fill={B} />
        <path d="M222 150 q30 -60 56 -40 q-20 40 -56 40z" fill={B} opacity=".85" />
        <ellipse cx="206" cy="124" rx="12" ry="30" fill={A} transform="rotate(20 206 124)" />
        <circle cx="96" cy="120" r="8" fill={A} /><circle cx="318" cy="270" r="9" fill={B} />
      </g>
    ),
  },
  home: {
    back: <><circle cx="200" cy="220" r="150" fill={C} /></>,
    main: (
      <g>
        <path d="M110 200 L200 120 L290 200 V300 H110z" fill={A} />
        <path d="M96 206 L200 112 L304 206" fill="none" stroke={B} strokeWidth="14" strokeLinejoin="round" strokeLinecap="round" />
        <rect x="178" y="236" width="44" height="64" rx="22" fill={B} />
      </g>
    ),
    detail: (
      <g fill={B}>
        <path d="M300 86 c0 -12 17 -12 17 0 c0 -12 17 -12 17 0 c0 12 -17 22 -17 26 c0 -4 -17 -14 -17 -26z" />
        <path d="M74 120 c0 -9 13 -9 13 0 c0 -9 13 -9 13 0 c0 9 -13 16 -13 19 c0 -3 -13 -10 -13 -19z" opacity=".7" />
        <circle cx="330" cy="250" r="7" />
      </g>
    ),
  },
  jobs: {
    back: <><rect x="64" y="84" width="272" height="240" rx="120" fill={C} /></>,
    main: (
      <g>
        <rect x="112" y="170" width="176" height="122" rx="18" fill={A} />
        <path d="M168 170 v-18 a14 14 0 0 1 14 -14 h36 a14 14 0 0 1 14 14 v18" fill="none" stroke={B} strokeWidth="10" />
        <rect x="112" y="212" width="176" height="12" fill={B} opacity=".85" />
      </g>
    ),
    detail: (
      <g fill="none" stroke={B} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round">
        <path d="M86 120 l40 -34 l26 22 l44 -40" />
        <path d="M176 66 h22 v22" />
      </g>
    ),
  },
  art: {
    back: <><circle cx="200" cy="215" r="150" fill={C} /></>,
    main: (
      <g>
        <path d="M200 96 c80 0 128 52 116 110 c-8 36 -50 28 -64 46 c-14 18 6 46 -28 50 c-90 10 -144 -40 -144 -100 c0 -60 50 -106 120 -106z" fill={A} />
        <circle cx="160" cy="160" r="16" fill={C} /><circle cx="214" cy="140" r="14" fill={B} /><circle cx="262" cy="176" r="14" fill={C} />
      </g>
    ),
    detail: (
      <g>
        <g transform="rotate(38 300 260)"><rect x="294" y="190" width="14" height="96" rx="7" fill={B} /><path d="M294 286 h14 l-7 26z" fill={A} /></g>
        <path d="M92 104 l6 14 l14 6 l-14 6 l-6 14 l-6 -14 l-14 -6 l14 -6z" fill={B} />
      </g>
    ),
  },
  mission: {
    back: <><circle cx="200" cy="200" r="150" fill={C} /></>,
    main: (
      <g>
        <circle cx="200" cy="170" r="54" fill={A} />
        <path d="M96 292 q30 -70 104 -70 q74 0 104 70z" fill={B} opacity=".9" />
      </g>
    ),
    detail: (
      <g stroke={A} strokeWidth="9" strokeLinecap="round">
        {Array.from({ length: 8 }, (_, k) => {
          const a = (k / 8) * Math.PI * 2;
          return <line key={k} x1={200 + Math.cos(a) * 74} y1={170 + Math.sin(a) * 74} x2={200 + Math.cos(a) * 96} y2={170 + Math.sin(a) * 96} />;
        })}
      </g>
    ),
  },
  stories: {
    back: <><circle cx="200" cy="215" r="150" fill={C} /></>,
    main: (
      <g>
        <path d="M110 130 q45 -16 90 6 v160 q-45 -22 -90 -6z" fill={A} />
        <path d="M290 130 q-45 -16 -90 6 v160 q45 -22 90 -6z" fill={B} opacity=".9" />
      </g>
    ),
    detail: (
      <g stroke={C} strokeWidth="6" strokeLinecap="round">
        <line x1="128" y1="170" x2="182" y2="178" /><line x1="128" y1="196" x2="182" y2="204" /><line x1="218" y1="178" x2="272" y2="170" />
      </g>
    ),
  },
};

export function ChapterScene({ art, label }: { art: ChapterArt; label: string }) {
  const s = SCENES[art];
  return (
    <svg viewBox="0 0 400 400" role="img" aria-label={label} className="vch-scene">
      <g className="vch-l vch-l-back">{s.back}</g>
      <g className="vch-l vch-l-main">{s.main}</g>
      <g className="vch-l vch-l-detail">{s.detail}</g>
    </svg>
  );
}

/** Guess a fitting scene from a chapter's words (used when the author hasn't picked one). */
export function chapterArtFor(text: string, index: number): ChapterArt {
  const t = text.toLowerCase();
  const pairs: [RegExp, ChapterArt][] = [
    [/school|book|class|student|learn/, "school"], [/food|meal|shower|water|eat/, "meal"], [/clinic|health|medical|doctor/, "clinic"],
    [/grocer|supply|supplies|market/, "groceries"], [/orphan|home|family|belong/, "home"], [/job|work|career|opportunit|earn/, "jobs"],
    [/art|music|creat|paint|song/, "art"], [/mission|love|faith|god|purpose/, "mission"], [/story|stories|news|update/, "stories"],
  ];
  return pairs.find(([re]) => re.test(t))?.[1] ?? CHAPTER_ART[index % CHAPTER_ART.length]!;
}
