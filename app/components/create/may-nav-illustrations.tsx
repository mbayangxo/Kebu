/**
 * Original sticker illustrations for May Lècor's pop-up navigation, drawn for
 * KEBU (no emoji fonts, no stock icons): pink and magenta inks, a white
 * die-cut border and a gold highlight, so the menu looks the same on every
 * phone. Decorative — the link text carries the meaning.
 */
const INK = "#e9006b", DEEP = "#7a0f3f", BLUSH = "#ffb3cf", GOLD = "#ffd166";

function Sticker({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <svg className="ms-sticker-icon" viewBox="0 0 48 48" width="30" height="30" aria-hidden="true" focusable="false" data-icon={label}>
      <g stroke="#fff" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" fill="#fff">{children}</g>
      <g strokeLinejoin="round" strokeLinecap="round">{children}</g>
    </svg>
  );
}

const shapes: Record<string, React.ReactNode> = {
  world: <>
    <circle cx="24" cy="24" r="17" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <path d="M12 18c6 2 8-3 13-1s3 7 9 6M14 31c5-3 9 1 12 4M30 10c-2 4 1 6 4 7" fill="none" stroke={INK} strokeWidth="3" />
    <path d="M33 30c3-6 9-5 9-1-3 0-4 2-5 5l-3 8" fill="none" stroke={DEEP} strokeWidth="2.5" />
    <circle cx="41" cy="28" r="2.2" fill={INK} />
  </>,
  camera: <>
    <rect x="7" y="15" width="34" height="23" rx="6" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <path d="M17 15l3-5h8l3 5" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <circle cx="24" cy="26" r="7" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <circle cx="22" cy="24" r="2" fill="#fff" />
    <circle cx="35" cy="20" r="1.8" fill={GOLD} />
  </>,
  mic: <>
    <rect x="17" y="6" width="14" height="22" rx="7" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <path d="M17 15h14M17 20h14" stroke={INK} strokeWidth="2" />
    <path d="M12 23c0 8 6 12 12 12s12-4 12-12M24 35v7M17 42h14" fill="none" stroke={DEEP} strokeWidth="2.5" />
    <path d="M38 8l2 4 4 1-4 2-1 4-2-4-4-1 4-2z" fill={GOLD} stroke={DEEP} strokeWidth="1.2" />
  </>,
  envelope: <>
    <rect x="6" y="12" width="36" height="25" rx="4" fill="#fff4f8" stroke={DEEP} strokeWidth="2.5" />
    <path d="M7 14l17 13 17-13" fill="none" stroke={INK} strokeWidth="2.5" />
    <path d="M24 34c-6-4-9-7-7-10s5-1 7 1c2-2 5-4 7-1s-1 6-7 10z" fill={INK} stroke={DEEP} strokeWidth="1.5" />
  </>,
  heartHands: <>
    <path d="M24 40C11 31 6 24 8 17s10-8 16-1c6-7 14-6 16 1s-3 14-16 23z" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <path d="M15 20c2-3 5-3 6 0" fill="none" stroke="#fff" strokeWidth="2.5" />
    <path d="M36 9l1.5 3 3 .5-2.5 2 .5 3-2.5-1.5-2.5 1.5.5-3-2.5-2 3-.5z" fill={GOLD} stroke={DEEP} strokeWidth="1" />
  </>,
  star: <>
    <path d="M24 5l5.5 11.5 12.5 1.8-9 8.8 2.1 12.4L24 33.6l-11.1 5.9 2.1-12.4-9-8.8 12.5-1.8z" fill={GOLD} stroke={DEEP} strokeWidth="2.5" />
    <circle cx="20" cy="22" r="1.8" fill={DEEP} /><circle cx="28" cy="22" r="1.8" fill={DEEP} />
    <path d="M20 27c2 2 6 2 8 0" fill="none" stroke={DEEP} strokeWidth="2" />
  </>,
  headphones: <>
    <path d="M9 30v-6a15 15 0 0130 0v6" fill="none" stroke={DEEP} strokeWidth="3.5" />
    <rect x="6" y="27" width="9" height="14" rx="4" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <rect x="33" y="27" width="9" height="14" rx="4" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <path d="M21 17l3-6 3 6" fill="none" stroke={GOLD} strokeWidth="2.5" />
  </>,
  clapper: <>
    <rect x="7" y="18" width="34" height="22" rx="3" fill={DEEP} stroke={DEEP} strokeWidth="2.5" />
    <path d="M7 18l32-8 2 7-32 8z" fill="#fff" stroke={DEEP} strokeWidth="2.5" />
    <path d="M14 15l4 6M22 13l4 6M30 11l4 6" stroke={INK} strokeWidth="3" />
    <path d="M20 26l8 5-8 5z" fill={BLUSH} />
  </>,
  vinyl: <>
    <circle cx="24" cy="24" r="17" fill="#2a0a18" stroke={DEEP} strokeWidth="2.5" />
    <circle cx="24" cy="24" r="11" fill="none" stroke="#5a1a36" strokeWidth="1.5" />
    <circle cx="24" cy="24" r="6" fill={INK} />
    <circle cx="24" cy="24" r="1.6" fill="#fff" />
    <path d="M33 11c3 2 5 5 5 8" fill="none" stroke={BLUSH} strokeWidth="2" />
  </>,
  magazine: <>
    <rect x="10" y="6" width="28" height="36" rx="3" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <path d="M15 13h18" stroke={INK} strokeWidth="3.5" />
    <circle cx="24" cy="27" r="7" fill={INK} />
    <path d="M15 38h18" stroke={DEEP} strokeWidth="2" />
  </>,
  pen: <>
    <path d="M11 37l4-12 18-18 8 8-18 18z" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <path d="M15 25l8 8M29 11l8 8" stroke={INK} strokeWidth="2.5" />
    <path d="M11 37l-3 4 5-1z" fill={DEEP} />
    <path d="M40 30l1.5 3 3 .5-2.5 2 .5 3-2.5-1.5-2.5 1.5.5-3-2.5-2 3-.5z" fill={GOLD} stroke={DEEP} strokeWidth="1" />
  </>,
  fans: <>
    <circle cx="16" cy="18" r="6" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <circle cx="32" cy="18" r="6" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <path d="M5 40c1-8 5-12 11-12s10 4 11 12M21 40c1-8 5-12 11-12s10 4 11 12" fill="#fff4f8" stroke={DEEP} strokeWidth="2.5" />
  </>,
  bag: <>
    <path d="M9 17h30l-3 24H12z" fill={INK} stroke={DEEP} strokeWidth="2.5" />
    <path d="M17 17v-3a7 7 0 0114 0v3" fill="none" stroke={DEEP} strokeWidth="2.5" />
    <path d="M24 33c-4-3-6-5-5-7s3-1 5 1c2-2 4-3 5-1s-1 4-5 7z" fill="#fff" />
  </>,
  sparkle: <>
    <path d="M24 6l4 14 14 4-14 4-4 14-4-14-14-4 14-4z" fill={BLUSH} stroke={DEEP} strokeWidth="2.5" />
    <circle cx="38" cy="10" r="3" fill={GOLD} stroke={DEEP} strokeWidth="1.2" />
  </>,
};

/** Pick an illustration from the page slug or label (works for renamed pages too). */
export function mayNavIconKey(slug: string, label: string, isWorld = false): keyof typeof shapes {
  const s = `${slug} ${label}`.toLowerCase();
  if (isWorld || /world/.test(s)) return "world";
  if (/update|news|photo|gallery/.test(s)) return /photo/.test(s) ? "camera" : "camera";
  if (/press|media kit/.test(s)) return "mic";
  if (/contact|book/.test(s)) return "envelope";
  if (/mayjor|good|foundation|charity/.test(s)) return "heartHands";
  if (/about|bio|story/.test(s)) return "star";
  if (/music/.test(s)) return "headphones";
  if (/video|film/.test(s)) return "clapper";
  if (/audio|listen|podcast/.test(s)) return "vinyl";
  if (/maygazine|magazine/.test(s)) return "magazine";
  if (/may by may|journal|diary|blog/.test(s)) return "pen";
  if (/fan|community|club/.test(s)) return "fans";
  if (/shop|store|merch/.test(s)) return "bag";
  return "sparkle";
}

export function MayNavIllustration({ slug, label, isWorld }: { slug: string; label: string; isWorld?: boolean }) {
  const key = mayNavIconKey(slug, label, isWorld);
  return <Sticker label={key}>{shapes[key]}</Sticker>;
}
